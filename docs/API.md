# JW Bets — API contract

**This file is the boundary between the backend and frontend tracks.** Backend sessions (B3–B8) make
it true; frontend sessions (F2–F6) mock it and do not wait for real endpoints. Both sides treat it as
binding.

Written by T0. Read [.agent/IDEA.md](../.agent/IDEA.md) for *why* any of this behaves the way it does
and [.agent/PLAN.md](../.agent/PLAN.md) for the data model and the money math. This document does not
re-argue those decisions.

If the code and this file disagree, that's a bug in one of them — fix it in I1 and say which one was
right.

---

## Conventions

### Base URL

All routes are under `/api`. Everything except the auth routes requires a session.

### Money is a string of paise. Always.

```json
{ "amountPaise": "700000" }
```

That is **₹7,000**. Not 7000, not 700000.00, not a number.

Money crosses the wire as a **decimal string of integer paise** because `BigInt` has no JSON
representation and `number` is a trap: the moment a rupee value is a JS `number`, someone adds two of
them and loses a paise to floating point. As a string, a careless `a + b` produces `"500000200000"` —
loud, obvious, caught in review — instead of a silently wrong total.

Rules:

- Every field holding money is named `...Paise` and is a string of digits, optionally `-` prefixed.
- The client parses with `BigInt(x)` at the edge and formats with `lib/money.ts`. Never `parseInt`,
  never `Number`, never arithmetic on the raw string.
- **The client never computes money.** Payouts, odds and previews are all computed server-side by
  `lib/pool.ts` and sent down. See "Odds" below.

### Odds are display-only strings

```json
{ "odds": "2.35" }
```

Decimal odds, as a string, rounded for display. Odds are a **ratio, not money** — but they are still
sent as a string so nobody is tempted to recompute a payout from them client-side. The only honest
payout figure is the one the server sends.

### Provisional vs final odds

Every response carrying odds also carries a boolean:

```json
{ "provisional": true }
```

- `provisional: true` — the bet is `OPEN`. Odds count `PENDING + SENT + CONFIRMED` contributions.
  These are **indicative and decorative**. The UI must render them as visibly soft — greyed, tagged,
  obviously not a promise. See "Live odds are indicative only" in IDEA.md.
- `provisional: false` — the bet is `LOCKED` or later. Odds count `CONFIRMED` only, were computed once
  at lock, are stored, and never recompute.

A client that renders provisional odds as if they were final is a bug, not a style choice.

### Time

- All timestamps are **ISO-8601 UTC** strings: `"2026-07-20T18:30:00.000Z"`.
- **Server time is authoritative.** Bet-carrying responses include `serverTime`. The countdown to
  `closesAt` must be driven by `serverTime` and drift-corrected against it — never by the device
  clock, which is wrong, in another timezone, or being cheated with.
- The server rejects late contributions regardless of what the client believed. The UI must handle
  that rejection (`BET_CLOSED`) gracefully rather than pretending the bet landed.

### Status is computed, never read raw

`status` on a bet is the **effective** status: `lib/lifecycle.ts` derives it from `(stored status, now)`.
A bet past `closesAt` reads `CLOSED` even though no cron ran. Clients render `status` as given.

### Errors

Every non-2xx response is:

```json
{
  "error": {
    "code": "BET_CLOSED",
    "message": "This bet closed at 18:30. No new money can go in.",
    "details": { "closesAt": "2026-07-20T18:30:00.000Z", "serverTime": "2026-07-20T18:30:04.120Z" }
  }
}
```

`message` is human-readable and safe to show. `details` is optional and code-specific.

| Code | HTTP | Meaning |
| --- | --- | --- |
| `UNAUTHENTICATED` | 401 | No session. Send them to sign-in. |
| `FORBIDDEN` | 403 | Signed in, but not allowed. Non-members get this on **every** room route — a non-member must never learn a room's bets or amounts. |
| `NOT_CREATOR` | 403 | Creator-only action (reconcile, confirm, lock, resolve, mark payout sent). |
| `NOT_ADMIN` | 403 | Room-admin-only action (resolve a dispute, promote/demote). |
| `NOT_WINNER` | 403 | Only the payee confirms a payout received. Creators may not confirm their own debts paid. |
| `NOT_FOUND` | 404 | Missing, or hidden from this user. |
| `VALIDATION_FAILED` | 422 | Bad shape. `details.fields` maps field → message. |
| `BET_CLOSED` | 409 | Money after `closesAt`, by server time. |
| `INVALID_TRANSITION` | 409 | Illegal lifecycle move (e.g. reopen after lock). `details.from` / `details.to`. |
| `BET_DISPUTED` | 409 | Frozen by a dispute. Resolution and payout are blocked. |
| `IMMUTABLE` | 409 | Attempt to edit a `CONFIRMED` contribution or payout. Corrections are new rows. |
| `ALREADY_EXISTS` | 409 | e.g. duplicate outcome label within a bet. |

---

## Object shapes

Referenced throughout. Fields marked *derived* are computed server-side and never stored.

### `UserRef`

Attached wherever a person is shown.

```json
{ "id": "clx0user0001", "name": "Dave", "image": "https://lh3.example/a.jpg" }
```

`email` is included **only** in `GET /api/auth/session` (your own) and room member lists.

### `Contribution`

One UPI transfer. Immutable once `CONFIRMED`.

```json
{
  "id": "clx0con00001",
  "amountPaise": "500000",
  "status": "PENDING",
  "placedAt": "2026-07-18T09:00:00.000Z",
  "sentAt": null,
  "confirmedAt": null,
  "voidedAt": null
}
```

`status`: `PENDING | SENT | CONFIRMED | VOID`.

### `Position`

A user's aggregate stake on **one** outcome. Totals are *derived* by summing contributions — there is
no stored total.

```json
{
  "id": "clx0pos00001",
  "user": { "id": "clx0user0001", "name": "Dave", "image": null },
  "outcomeId": "clx0out00001",
  "totalPaise": "700000",
  "confirmedPaise": "500000",
  "outstandingPaise": "200000",
  "contributions": [ /* Contribution[] */ ]
}
```

- `totalPaise` — *derived*, `PENDING + SENT + CONFIRMED` (excludes `VOID`). What they've committed to.
- `confirmedPaise` — *derived*, `CONFIRMED` only. What's actually in the pot.
- `outstandingPaise` — *derived*, `totalPaise - confirmedPaise`. **This drives the red dot.** Non-zero
  means this person still owes the creator money. The red dot does the chasing so nobody has to nag in
  the group chat.

A ₹5,000 bet plus a ₹2,000 top-up is **one** position of ₹7,000 with **two** contributions — never two
positions. If only the ₹5,000 is confirmed at lock, the ₹2,000 voids and the position survives at
₹5,000.

### `Outcome`

```json
{
  "id": "clx0out00001",
  "label": "Arsenal",
  "sortOrder": 0,
  "poolPaise": "1500000",
  "bettorCount": 6,
  "odds": "2.35",
  "isWinner": false,
  "positions": [ /* Position[] */ ]
}
```

- `poolPaise` — *derived*. Counts the same statuses the current `provisional` flag implies.
- `odds` — *derived*, display-only string. `null` when this outcome has no money (division by zero is
  not an edge case to crash on; it's an outcome nobody backed).
- `isWinner` — `false` until `RESOLVED`.
- `positions` — **everything is public**: amounts, names, who's in for what. Hiding stakes was
  considered and dropped — odds *are* the pool split, so showing odds while hiding totals is
  arithmetically incoherent. See "Fully open" in IDEA.md.

### `Payout`

```json
{
  "id": "clx0pay00001",
  "user": { "id": "clx0user0001", "name": "Dave", "image": null },
  "amountPaise": "1175000",
  "status": "PENDING",
  "kind": "WIN",
  "sentAt": null,
  "confirmedAt": null
}
```

`status`: `PENDING | SENT | CONFIRMED`. Creator marks `SENT`; **the payee marks `CONFIRMED`.**

`kind`: `WIN | REFUND` — **resolved by B6.** A refund on a `VOID` bet (nobody backed the winner, a
dispute upheld, a manual void) is not a win; B8's leaderboard P&L must not count it as one. Refunds are
always face value, never rake-adjusted.

### `Dispute`

```json
{
  "id": "clx0dis00001",
  "betId": "clx0bet00001",
  "raisedBy": { "id": "clx0user0002", "name": "Sam", "image": null },
  "reason": "Match was abandoned at half time, criteria say 90 minutes.",
  "status": "OPEN",
  "raisedAgainst": "RESOLVED",
  "resolutionNote": null,
  "createdAt": "2026-07-21T10:00:00.000Z",
  "resolvedAt": null,
  "resolvedBy": null
}
```

`raisedAgainst`: `RESOLVED | VOID` — what this dispute was raised against. Recorded, not derived: raising
a dispute flips the bet to `DISPUTED`, which destroys the evidence of what was frozen. Its polarity
decides what `UPHELD` / `REJECTED` do — see "Disputes — B7" below.

`resolutionNote` — the admin's reasoning, set on resolve. `null` until then.

### `BetSummary`

For lists. No positions, no contributions.

```json
{
  "id": "clx0bet00001",
  "roomSlug": "euros-2028",
  "title": "Who wins the league?",
  "status": "OPEN",
  "creator": { "id": "clx0user0001", "name": "Dave", "image": null },
  "outcomeCount": 4,
  "bettorCount": 11,
  "poolPaise": "4500000",
  "provisional": true,
  "opensAt": "2026-07-17T00:00:00.000Z",
  "closesAt": "2026-07-20T18:30:00.000Z",
  "reconcileBy": "2026-07-21T04:30:00.000Z",
  "eventAt": "2026-07-21T14:00:00.000Z",
  "myOutstandingPaise": "200000",
  "myStakePaise": "700000"
}
```

`myStakePaise` / `myOutstandingPaise` are `null` when the caller has no position — that's how a list row
knows to show "you're not in this one" vs. "you still owe ₹2,000".

---

## Auth — B3

Magic link, no passwords, one tap from WhatsApp. Auth.js (NextAuth v5) owns `/api/auth/*` as a
catch-all; the frontend uses the Auth.js client helpers (`signIn("email", …)`, `signOut()`) rather than
hand-rolling these calls. Sessions are DB-backed (`Session` table), not JWT.

Implementation note (B3): Auth.js v5's mail provider is `next-auth/providers/nodemailer`, whose
default id is `"nodemailer"` — B3 overrides it to `id: "email"` so `signIn("email", …)` and
`/api/auth/signin/email` match this contract exactly rather than the library's default naming.
`GET /api/auth/session` is served by a literal route (`app/api/auth/session/route.ts`), which Next.js
prefers over the `[...nextauth]` catch-all for that exact path — that's how its response gets this
contract's shape instead of Auth.js's default `{ user, expires }`.

### `GET /api/auth/session`

The signed-in user, or `null`. Cheap; call it to gate the shell.

**200**

```json
{
  "user": {
    "id": "clx0user0001",
    "name": "Dave",
    "email": "dave@example.com",
    "image": null
  },
  "serverTime": "2026-07-18T09:00:00.000Z"
}
```

Signed out — **200** (not 401; asking "who am I" is always legal):

```json
{ "user": null, "serverTime": "2026-07-18T09:00:00.000Z" }
```

### `POST /api/auth/signin/email`

Auth.js-managed. Sends the magic link. The UI is one field, one button, then a "check your email"
state — it never learns whether the address existed, and must not imply it did.

**Request** (form-encoded, via the Auth.js client): `email`, `callbackUrl`.

**Errors:** `VALIDATION_FAILED` on a malformed address.

### `POST /api/auth/signout`

Auth.js-managed. Clears the session.

---

## Rooms — B3

Rooms are real containers ("Euros 2028", "Random", "Office"). Bets live inside one; leaderboards are
per-room.

**Every route below is member-gated.** A non-member gets `FORBIDDEN` — never a 404-shaped hint or a
partial payload.

### `GET /api/rooms`

Rooms I'm in.

**200**

```json
{
  "rooms": [
    {
      "id": "clx0room0001",
      "slug": "euros-2028",
      "name": "Euros 2028",
      "role": "ADMIN",
      "memberCount": 18,
      "openBetCount": 3,
      "myOutstandingPaise": "200000",
      "createdAt": "2026-06-01T12:00:00.000Z"
    }
  ]
}
```

`myOutstandingPaise` aggregates across the room's live bets — it's what makes a room row shout that you
owe someone money.

### `POST /api/rooms`

Create a room. The creator becomes its first member, with role `ADMIN`.

**Request**

```json
{ "name": "Euros 2028" }
```

**201** → the `GET /api/rooms/{slug}` shape.

Slug is derived from the name server-side, URL-safe, and unique; collisions get a suffix
(`euros-2028-2`). The client does not send a slug.

**Errors:** `VALIDATION_FAILED` (empty name, > 60 chars).

### `GET /api/rooms/{slug}`

**200**

```json
{
  "id": "clx0room0001",
  "slug": "euros-2028",
  "name": "Euros 2028",
  "role": "ADMIN",
  "memberCount": 18,
  "createdBy": { "id": "clx0user0001", "name": "Dave", "image": null },
  "createdAt": "2026-06-01T12:00:00.000Z",
  "openDisputeCount": 0,
  "serverTime": "2026-07-18T09:00:00.000Z"
}
```

`openDisputeCount` is `0` for non-admins; it drives the admin's dispute-queue badge.

**Errors:** `FORBIDDEN` (not a member), `NOT_FOUND`.

### `GET /api/rooms/{slug}/members`

**200**

```json
{
  "members": [
    {
      "user": { "id": "clx0user0001", "name": "Dave", "image": null, "email": "dave@example.com" },
      "role": "ADMIN",
      "joinedAt": "2026-06-01T12:00:00.000Z"
    }
  ]
}
```

### `GET /api/rooms/{slug}/invite`

The link you'd paste into WhatsApp. **Admin only.**

**200**

```json
{ "url": "https://jwbets.example/rooms/euros-2028/join?token=8f3c…" }
```

**Resolved by B3.** The invite is `Room.inviteToken` (opaque, `@unique @default(cuid())`), not the bare
slug — a room's slug alone must not be enough to join, so `.agent/PLAN.md`'s `Room` row now carries
this column. Not rotated by B3; rotation is a future admin action.

**Errors:** `NOT_ADMIN`.

### `POST /api/rooms/{slug}/join`

Join from an invite link. Idempotent — joining twice is a no-op, not an error.

**Request**

```json
{ "token": "8f3c…" }
```

**200** → the `GET /api/rooms/{slug}` shape.

**Errors:** `NOT_FOUND` (bad slug), `FORBIDDEN` (bad/expired token).

### `PATCH /api/rooms/{slug}/members/{userId}`

Promote/demote. **Admin only.**

**Request**

```json
{ "role": "ADMIN" }
```

**200** → the member object.

**Errors:** `NOT_ADMIN`, `VALIDATION_FAILED` (last admin may not demote themselves — a room with no
admin has nobody to resolve disputes).

---

## Bets — B4

### `GET /api/rooms/{slug}/bets`

**Query:** `status` (optional; repeatable, e.g. `?status=OPEN&status=CLOSED`), `cursor`, `limit`
(default 20, max 50).

**200**

```json
{
  "bets": [ /* BetSummary[] */ ],
  "nextCursor": null,
  "serverTime": "2026-07-18T09:00:00.000Z"
}
```

Ordered by `closesAt` ascending among live bets, then by `resolvedAt` descending among finished ones —
the thing closing next is the thing you care about.

### `POST /api/rooms/{slug}/bets`

Create a bet. Lands in `DRAFT`; publishing is a separate step.

**Request**

```json
{
  "title": "Who wins the league?",
  "description": "Optional colour.",
  "resolutionCriteria": "Final Premier League table on the BBC site at 23:59 on the last matchday.",
  "upiId": "dave@okhdfcbank",
  "upiQrUrl": "https://…/qr.png",
  "rakeEnabled": false,
  "rakeBps": 0,
  "opensAt": "2026-07-17T00:00:00.000Z",
  "closesAt": "2026-07-20T18:30:00.000Z",
  "reconcileBy": "2026-07-21T04:30:00.000Z",
  "eventAt": "2026-07-21T14:00:00.000Z",
  "outcomes": [
    { "label": "Arsenal", "sortOrder": 0 },
    { "label": "Chelsea", "sortOrder": 1 },
    { "label": "Spurs", "sortOrder": 2 },
    { "label": "Anyone else", "sortOrder": 3 }
  ]
}
```

Rules the UI should enforce up front and the server enforces regardless:

- `resolutionCriteria` is **required**. It is the single thing standing between this app and an
  argument. Don't let it be optional in the form.
- 2+ outcomes; labels unique within the bet (`ALREADY_EXISTS`); N-outcome, binary is just N=2.
- Timeline: `opensAt < closesAt <= reconcileBy`, and `eventAt` (if given) is not before `closesAt`.
  Violations return `VALIDATION_FAILED` with `details.fields` naming the offending field and a message
  a human can act on.
- `rakeBps` must be `0` when `rakeEnabled` is false; `1..10000` otherwise. Rake defaults **off** —
  see IDEA.md on why turning it on is a bigger decision than it looks.

**201** → full bet detail.

### `GET /api/bets/{betId}`

**The main screen.** Everything F3 renders comes from here.

**Resolved by B4:** a `DRAFT`'s terms aren't public until publish ("After this, the terms are public
and binding" below) — so a room member who isn't the bet's creator gets `NOT_FOUND` for a `DRAFT`, same
as a stranger would for any hidden resource. The creator always sees their own draft. This applies to
both this endpoint and `GET /api/rooms/{slug}/bets` (a `DRAFT` is simply absent from another member's
list).

**200**

```json
{
  "id": "clx0bet00001",
  "roomSlug": "euros-2028",
  "title": "Who wins the league?",
  "description": "Optional colour.",
  "resolutionCriteria": "Final Premier League table on the BBC site at 23:59 on the last matchday.",
  "creator": { "id": "clx0user0001", "name": "Dave", "image": null },
  "isCreator": false,
  "isRoomAdmin": false,

  "status": "OPEN",
  "provisional": true,
  "serverTime": "2026-07-18T09:00:00.000Z",

  "upiId": "dave@okhdfcbank",
  "upiQrUrl": "https://…/qr.png",

  "rakeEnabled": false,
  "rakeBps": 0,

  "opensAt": "2026-07-17T00:00:00.000Z",
  "closesAt": "2026-07-20T18:30:00.000Z",
  "reconcileBy": "2026-07-21T04:30:00.000Z",
  "eventAt": "2026-07-21T14:00:00.000Z",
  "lockedAt": null,
  "resolvedAt": null,
  "disputeWindowEndsAt": null,
  "voidedAt": null,
  "voidReason": null,

  "pool": {
    "totalPaise": "4500000",
    "rakePaise": "0",
    "distributablePaise": "4500000",
    "bettorCount": 11
  },

  "outcomes": [ /* Outcome[] */ ],
  "winningOutcomeId": null,

  "myPositions": [ /* Position[] — plural: the schema permits backing two outcomes */ ],
  "myOutstandingPaise": "200000",
  "myProjectedReturnPaise": "1645000",

  "payouts": [],
  "disputes": [],

  "canPlaceBet": true,
  "canDispute": false
}
```

Notes that matter:

- `myPositions` is an **array**. One user may hold positions on two outcomes of the same bet — the
  schema allows hedging and IDEA.md lists "should the UI?" as an open question. The contract doesn't
  foreclose it.
- `myProjectedReturnPaise` is what the caller would get **at current odds**, and inherits `provisional`.
  While `OPEN` it is a guess that moves every time anyone else bets. Render it as softly as the odds.
  `null` if they hold no position or backed an outcome with no path to a return.
- `pool.rakePaise` is `"0"` when rake is off, which is the default and the common case.
- `canPlaceBet` / `canDispute` are the server's opinion, so the UI doesn't reimplement
  `lib/lifecycle.ts`. They are hints for **rendering**, not security — the server re-checks on write.
- `payouts` is empty until generated; `disputes` lists all, newest first.

**Errors:** `FORBIDDEN` (not a room member), `NOT_FOUND`.

### `PATCH /api/bets/{betId}`

Edit. **`DRAFT` only** — once money can move, the terms are frozen. Creator only.

**Request:** any subset of the create body, including `outcomes` (full replacement).

**200** → bet detail.

**Errors:** `NOT_CREATOR`, `INVALID_TRANSITION` (not a draft), `VALIDATION_FAILED`.

### `POST /api/bets/{betId}/publish`

`DRAFT → OPEN`. Creator only. After this, the terms are public and binding.

**200** → bet detail. **Errors:** `NOT_CREATOR`, `INVALID_TRANSITION`.

### `POST /api/bets/{betId}/close`

Manual early close. `OPEN → CLOSED`. Creator only. (`closesAt` does this on its own; this is the
"stop, now" button.)

**200** → bet detail. **Errors:** `NOT_CREATOR`, `INVALID_TRANSITION`.

### `POST /api/bets/{betId}/reopen`

`CLOSED → OPEN`. Creator only, and **only before lock**. Illegal afterwards — reopening a locked pool
would rewrite odds people already saw as final.

**Request (optional):**

```json
{ "newClosesAt": "2026-07-22T18:30:00.000Z" }
```

Only required when the bet's stored `closesAt` has already passed (a postponement) — reopening without
moving the deadline out would close again the instant it opened, which `lib/lifecycle.ts`'s `canReopen`
rejects as `INVALID_TRANSITION`. `newClosesAt` is optional when the deadline is still ahead (a manual
early close, reopened).

**200** → bet detail. **Errors:** `NOT_CREATOR`, `INVALID_TRANSITION` (`details.from: "LOCKED"`, or a
missing/past `newClosesAt` on a postponement).

**⚠ Known gap (found by F5):** `lib/lifecycle.ts`'s `canReopen` / `canTransition` already accept
`newClosesAt` via `TransitionOptions`, but `app/api/bets/{betId}/reopen/route.ts` never reads it from the
request body, never passes it through to `canReopen`, and never writes `closesAt` on the update — so a
postponement (`closesAt` already in the past) always fails with `INVALID_TRANSITION` today, regardless of
what the client sends. F5 builds its reopen control to *this* contract (a conditional `newClosesAt`
input, required once `closesAt` has passed) and flags the fix here rather than silently working around
it; wiring the route through is a small, contained B-track fix.

---

## Contributions — B5

### `POST /api/bets/{betId}/contributions`

Put money in, or top up. Creates the `Position` if the caller has none for this outcome, then
**appends** a `Contribution`. Never mutates an existing row.

**Request**

```json
{ "outcomeId": "clx0out00001", "amountPaise": "500000" }
```

**201**

```json
{
  "contribution": { /* Contribution */ },
  "position": { /* Position — merged total across all contributions */ },
  "bet": { /* bet detail, odds already moved */ }
}
```

The returned `position.totalPaise` is the **merged** total: bet ₹5,000, top up ₹2,000, get one ₹7,000
position with two contributions. F4's top-up screen shows the resulting merged total, not a second bet.

**Errors:**

- `BET_CLOSED` — past `closesAt` **by server time**. The single most important rejection in the app:
  a pledge that arrives after the pool is real makes everyone's payout wrong. `details` carries
  `closesAt` and `serverTime` so the UI can say "closed 4 seconds ago" instead of "something failed".
- `VALIDATION_FAILED` — `amountPaise` not a positive integer string.
- `FORBIDDEN` — not a room member. `NOT_FOUND` — bad bet/outcome.

### `POST /api/contributions/{id}/sent`

`PENDING → SENT`. The **bettor** claims they've paid over UPI.

This is a claim, not proof, and the UI must say so. The creator confirms separately, by eyeballing
their own UPI notifications.

**200** → `{ "contribution": { … }, "bet": { … } }`

**Errors:** `FORBIDDEN` (not your contribution), `IMMUTABLE` (already `CONFIRMED`),
`INVALID_TRANSITION` (already `VOID`).

### `POST /api/bets/{betId}/odds/preview`

Backs F4's live "if you bet X you'd get Y", recalculated **as they type**. Wraps `previewOdds()` from
`lib/pool.ts`. Pure read, no writes, safe to call on every keystroke (debounced).

**Request**

```json
{ "outcomeId": "clx0out00001", "amountPaise": "200000" }
```

**200**

```json
{
  "provisional": true,
  "poolBeforePaise": "4500000",
  "poolAfterPaise": "4700000",
  "yourStakePaise": "200000",
  "yourTotalOnOutcomePaise": "200000",
  "projectedReturnPaise": "640000",
  "oddsBefore": "2.35",
  "oddsAfter": "2.14",
  "outcomes": [
    { "id": "clx0out00001", "label": "Chelsea", "poolPaise": "2200000", "odds": "2.14" }
  ]
}
```

`oddsBefore` → `oddsAfter` is the point: it shows people **they are moving their own odds**. That's
what makes pari-mutuel click, and it's why the preview recalculates live rather than on submit.

`projectedReturnPaise` is an **estimate that will move** — every later bet changes it, and the real
number only exists at lock. Say so on screen; don't let it read as a quote.

**Errors:** `BET_CLOSED`, `VALIDATION_FAILED`, `FORBIDDEN`.

---

## Reconcile & lock — B6

The phase that exists because pool odds must be computed from money **actually in the pot**.

### `GET /api/bets/{betId}/reconcile`

The creator's console. Every contribution on the bet, so they can work down their UPI notifications in
one pass. **Creator only.**

This screen is the ~20 manual confirmations per bet that IDEA.md names as the most likely thing to
quietly kill the app. It is the ongoing cost. Design and serve it accordingly.

**200**

```json
{
  "betId": "clx0bet00001",
  "status": "CLOSED",
  "reconcileBy": "2026-07-21T04:30:00.000Z",
  "serverTime": "2026-07-21T03:00:00.000Z",
  "totals": {
    "committedPaise": "4500000",
    "confirmedPaise": "3800000",
    "outstandingPaise": "700000",
    "outstandingBettorCount": 3
  },
  "rows": [
    {
      "contributionId": "clx0con00001",
      "user": { "id": "clx0user0002", "name": "Sam", "image": null },
      "outcome": { "id": "clx0out00001", "label": "Arsenal" },
      "amountPaise": "500000",
      "status": "SENT",
      "placedAt": "2026-07-18T09:00:00.000Z",
      "sentAt": "2026-07-18T09:02:00.000Z",
      "confirmedAt": null,
      "isTopUp": false
    }
  ]
}
```

Rows sort **outstanding first** (`SENT`, then `PENDING`, then `CONFIRMED`), then oldest first.
`isTopUp` is true when the user already had a contribution on this position — a second transfer needs
its own confirmation and the creator needs to know to look for two payments.

**Errors:** `NOT_CREATOR`, `NOT_FOUND`.

### `POST /api/contributions/{id}/confirm`

`PENDING | SENT → CONFIRMED`. **Creator only.** The money is now real and counts toward final odds.

**`CONFIRMED` is immutable.** There is no un-confirm. A mistake is corrected with a new, compensating
contribution row plus an audit entry — never an edit. Money apps keep an append-only record, not a
mutable balance.

**200** → `{ "contribution": { … }, "totals": { … } }`

**Errors:** `NOT_CREATOR`, `IMMUTABLE` (already confirmed), `INVALID_TRANSITION` (bet is `LOCKED`+).

Bulk variant, because twenty taps is the whole problem:

### `POST /api/bets/{betId}/contributions/confirm`

**Request**

```json
{ "contributionIds": ["clx0con00001", "clx0con00002"] }
```

**200**

```json
{
  "confirmed": ["clx0con00001"],
  "failed": [{ "id": "clx0con00002", "code": "IMMUTABLE", "message": "Already confirmed." }],
  "totals": { /* … */ }
}
```

Partial success is a **200** with a `failed` array — one already-confirmed row must not roll back the
other nineteen.

### `POST /api/contributions/{id}/void`

`PENDING | SENT → VOID`. Creator only, during `CLOSED`. For "they said they sent it, they didn't".
Voiding one contribution does not touch the rest of the position — a confirmed ₹5,000 survives its
voided ₹2,000 top-up.

**200** → `{ "contribution": { … }, "totals": { … } }`

**Errors:** `NOT_CREATOR`, `IMMUTABLE`, `INVALID_TRANSITION`.

### `POST /api/bets/{betId}/lock`

`CLOSED → LOCKED`. Creator only (or on/after `reconcileBy`).

Everything happens here, in one transaction:

1. Every unconfirmed contribution → `VOID`.
2. Final odds computed from `CONFIRMED` only, and **stored**. They never recompute.
3. Bet → `LOCKED`. **The odds are now real.** This reveal is the payoff for the whole reconciliation
   phase — F5 shows the before/after so the creator understands what they just did to everyone's payout.

If every contribution voids, or only one bettor remains, the bet goes to `VOID` instead — a pool of one
isn't a bet.

**200**

```json
{
  "bet": { /* bet detail, provisional now false */ },
  "lockSummary": {
    "voidedContributions": [
      {
        "user": { "id": "clx0user0003", "name": "Priya", "image": null },
        "outcome": { "id": "clx0out00002", "label": "Chelsea" },
        "amountPaise": "200000"
      }
    ],
    "oddsBefore": [{ "outcomeId": "clx0out00001", "odds": "2.35" }],
    "oddsAfter": [{ "outcomeId": "clx0out00001", "odds": "2.11" }],
    "poolBeforePaise": "4500000",
    "poolAfterPaise": "3800000"
  }
}
```

**Errors:** `NOT_CREATOR`, `INVALID_TRANSITION`, `BET_DISPUTED`.

**Resolved by B6:** `Bet.lockedOdds` (`Json?`) stores the odds computed at lock — every amount a
decimal string of paise, since `Json` has no `BigInt`. Written once, in the same transaction as the
`LOCKED` transition, and never recomputed; `buildBetDetail`/`buildBetSummary` read it instead of calling
`computeOdds` again once `lockedAt` is set. See `.agent/PLAN.md`'s data model.

---

## Resolve & payouts — B6

### `POST /api/bets/{betId}/resolve`

`LOCKED → RESOLVED`. Creator only. **Provisional** — it opens the dispute window.

The confirm dialog must spell out that this is disputable and show the creator the
`resolutionCriteria` they themselves wrote, back to them.

**Request**

```json
{ "winningOutcomeId": "clx0out00001" }
```

**200** → bet detail, with `disputeWindowEndsAt` set.

**Errors:** `NOT_CREATOR`, `INVALID_TRANSITION` (not locked), **`BET_DISPUTED`** — a creator cannot
resolve past a dispute freeze. `NOT_FOUND` (outcome not on this bet).

### `POST /api/bets/{betId}/payouts`

Generate payouts. Legal only once `disputeWindowEndsAt` has passed **with no open dispute**.

Runs `computePayouts()` in a transaction and asserts **`sum(payouts) == distributable` exactly**
before committing. If the assertion fails, nothing commits. Integer division loses paise; the
largest-remainder method puts them back. If money vanished, the transaction aborts rather than paying
out a number that doesn't add up.

**If nobody backed the winning outcome** → the bet goes to `VOID` and everyone is refunded at face
value, **no rake**. This is routine, not an edge case. The response is the bet in `VOID`, with the
refunds in `payouts`.

**200**

```json
{
  "bet": { /* … */ },
  "payouts": [ /* Payout[] */ ],
  "distributablePaise": "3800000",
  "sumPayoutsPaise": "3800000"
}
```

`distributablePaise` and `sumPayoutsPaise` are both returned **so the client can assert they match**.
They always will; showing them is how the app earns trust about the thing it can't enforce.

**Errors:** `NOT_CREATOR`, `INVALID_TRANSITION` (window still open), `BET_DISPUTED`.

### `GET /api/bets/{betId}/payouts`

**200** → `{ "payouts": [ /* Payout[] */ ], "distributablePaise": "3800000", "sumPayoutsPaise": "3800000" }`

Any room member may read them. Everything is visible to everyone.

### `POST /api/payouts/{id}/sent`

`PENDING → SENT`. **Creator only.** They've sent the UPI transfer.

**200** → `{ "payout": { … } }`. **Errors:** `NOT_CREATOR`, `IMMUTABLE`.

### `POST /api/payouts/{id}/confirm`

`SENT → CONFIRMED`. **The payee only — never the creator.** Otherwise people confirm their own debts
paid, and the one number the app exists to record becomes worthless.

When every payout on the bet is `CONFIRMED`, the bet becomes `SETTLED` (terminal).

**200** → `{ "payout": { … }, "bet": { /* SETTLED once all confirmed */ } }`

**Errors:** **`NOT_WINNER`** (you are not the payee — this is the one the creator hits), `IMMUTABLE`.

---

## Disputes — B7

The trust backstop. Nobody should ever be sole judge of money they are personally holding.

### `POST /api/bets/{betId}/disputes`

Raise a dispute. **Freezes the bet → `DISPUTED` and blocks payout generation.**

Open to any member **with CONFIRMED stake in the pool**, and only while `disputeWindowEndsAt` is in the
future — which includes a **pending void** (see `POST /void` below), not only a `RESOLVED` bet. A reason
is required. The UI must explain plainly, before they tap, that this freezes the money and escalates to
the room admin.

CONFIRMED only, deliberately: a position whose contributions are all `VOID` (unpaid at lock) is someone
who didn't pay, and whoever can force a refund must be whoever gets one — otherwise a non-payer gets a
veto over a pool they were never in. "I paid and the creator never confirmed me" is a real grievance, but
it's a reconciliation dispute that's time-barred at lock, not this gate's to reopen.

One open dispute per bet: an already-open dispute on the same bet is `BET_DISPUTED`, not a second row.

**Request**

```json
{ "reason": "Match was abandoned at half time; criteria say a 90-minute result." }
```

**201** → `{ "dispute": { … }, "bet": { /* status: "DISPUTED" */ } }`

**Errors:** `FORBIDDEN` (no CONFIRMED stake in this pool), `INVALID_TRANSITION` (window closed / not
`RESOLVED` or a pending void), `BET_DISPUTED` (already an open dispute), `VALIDATION_FAILED` (empty
reason).

### `GET /api/rooms/{slug}/disputes`

The admin queue. **Admin only.** `?status=OPEN` (default) `| UPHELD | REJECTED | all`.

**200**

```json
{
  "disputes": [
    {
      "dispute": { /* Dispute */ },
      "bet": {
        "id": "clx0bet00001",
        "title": "Who wins the league?",
        "resolutionCriteria": "Final Premier League table on the BBC site…",
        "winningOutcome": { "id": "clx0out00001", "label": "Arsenal" },
        "poolPaise": "3800000",
        "creator": { "id": "clx0user0001", "name": "Dave", "image": null }
      }
    }
  ]
}
```

The criteria ship with the dispute deliberately — it's the document the admin is adjudicating against.

**Errors:** `NOT_ADMIN`.

### `POST /api/disputes/{id}/resolve`

Any room member may call this — **not `NOT_ADMIN`-gated at the route.** The lifecycle guard
(`lib/lifecycle.ts`) is the one place that enforces "admin, and never the creator", and it's checked in
this order deliberately: a creator who isn't an admin gets `BET_DISPUTED` ("someone other than you has to
settle it"), never `NOT_ADMIN` ("only an admin can do this") — the honest denial for the person actually
being blocked. Gating the route on `assertRoomAdmin` instead would throw `NOT_ADMIN` before the
creator-check ever ran, and would move the adjudication rule out of the one file that owns and tests it.
A plain member (non-admin, non-creator) still gets `NOT_ADMIN`.

**Request**

```json
{ "decision": "UPHELD", "note": "Abandoned game, criteria are explicit." }
```

The dispute's `raisedAgainst` decides what `UPHELD` / `REJECTED` do — it was raised against `RESOLVED`
(a normal resolution) or a pending `VOID` (see `POST /void` below):

| `raisedAgainst` | `UPHELD` →                                | `REJECTED` →                          |
| --------------- | ------------------------------------------ | --------------------------------------- |
| `RESOLVED`      | `VOID`, everyone refunded now (no rake)     | `RESOLVED`, payouts may proceed         |
| `VOID`          | `RESOLVED` — the void is reversed, no refunds | `VOID`, everyone refunded now (no rake) |

**Decided in B7: a rejected dispute expires the window immediately** rather than restarting it. The
admin adjudicated the resolution against the criteria, not merely the one complainant, so the verdict is
about the bet — and it closes an infinite re-freeze loop where a second member disputes the instant the
first is rejected. A second `POST /disputes` call after a `REJECTED` resolve gets `INVALID_TRANSITION`,
not a fresh window.

**Decided in B7: creators are barred from resolving disputes on their own bets, even when they're also a
room admin** — the creator-check in `lib/lifecycle.ts` runs before the admin-check, unconditionally.
**In a room where the creator is the only admin, the dispute has nobody to adjudicate and the bet parks
at `DISPUTED`** — no timeout, no auto-expiry; auto-resolving after N days is the same failure as letting
the creator adjudicate, only slower. The workaround is promoting a second admin via
`PATCH /api/rooms/{slug}/members/{userId}`.

**200** → `{ "dispute": { … }, "bet": { … } }`

**Errors:** `NOT_ADMIN` (a plain member), `BET_DISPUTED` (the creator, even as an admin),
`INVALID_TRANSITION` (already resolved).

### `POST /api/bets/{betId}/void`

**Creator only** (never an admin — an admin who could unilaterally void someone else's pool would be a
second get-out-of-jail card; the only route to `VOID` from a room admin is upholding a dispute, above).

**Provisional, mirroring resolve → payouts.** Sets the bet `VOID` with a fresh 24h
`disputeWindowEndsAt` and writes **no refund rows yet** — refunds land only once the window closes
clean, via `POST /api/bets/{betId}/payouts` (which finalizes a pending void instead of generating normal
payouts once the bet is `VOID` — see below). This makes a creator-initiated void **disputable on the
same terms as a resolution**: otherwise void is a get-out-of-jail card for a creator who dislikes where
the pool landed.

Destructive: the UI confirms first and says plainly what it does to other people's money, and that it
opens a 24h objection window before anyone is paid.

Blocked once any `Payout` row already exists on the bet (`INVALID_TRANSITION`, "Payouts have already been
generated") — matches "`CONFIRMED` payouts are immutable".

**Request**

```json
{ "reason": "Fixture postponed indefinitely." }
```

**200** → `{ "bet": { /* VOID, disputeWindowEndsAt set */ }, "refunds": [] }`

**Errors:** `NOT_CREATOR`, `BET_DISPUTED` (blocked by an existing freeze), `INVALID_TRANSITION` (payouts
already exist, or the bet is already `SETTLED`).

**`Payout.kind`** (`WIN | REFUND`, shipped in B6) — every refund B7 writes (dispute-uphold, manual void)
uses `kind: "REFUND"`, the same as B6's own void paths, all funnelled through the one shared helper in
`lib/refunds.ts` so "no rake on a refund" is enforced in exactly one place.

**`POST /api/bets/{betId}/payouts` also finalizes a pending void.** Once `disputeWindowEndsAt` has
passed with no open dispute, calling it on a `VOID` bet writes the refund rows (same response shape as a
normal payout generation, so the frontend contract doesn't fork) instead of computing winners.

---

## Leaderboard & history — B8

Computed from **`SETTLED` bets only**. Provisional, disputed, and void money never counts — a refund is
not a win, and a resolved-but-unpaid bet is not money anyone has.

### `GET /api/rooms/{slug}/leaderboard`

**200**

```json
{
  "rows": [
    {
      "rank": 1,
      "user": { "id": "clx0user0002", "name": "Sam", "image": null },
      "netPaise": "1240000",
      "stakedPaise": "5000000",
      "returnedPaise": "6240000",
      "betsPlaced": 14,
      "betsWon": 9,
      "winRatePct": "64.3",
      "biggestWinPaise": "800000",
      "biggestWin": { "betId": "clx0bet00009", "title": "Dave texts his ex by Christmas" },
      "worstCallPaise": "-450000",
      "worstCall": { "betId": "clx0bet00004", "title": "Who wins the league?" }
    }
  ],
  "generatedAt": "2026-07-22T09:00:00.000Z"
}
```

`netPaise` is signed: `returnedPaise - stakedPaise`. It's the number people screenshot into the group
chat, so it must tie exactly to the payout rows.

`winRatePct` is a **display string**, not a float to compute with.

### `GET /api/rooms/{slug}/history`

**Query:** `userId` (optional; defaults to the caller), `cursor`, `limit`.

**200**

```json
{
  "entries": [
    {
      "bet": { "id": "clx0bet00004", "title": "Who wins the league?", "status": "SETTLED" },
      "outcome": { "id": "clx0out00002", "label": "Chelsea" },
      "stakedPaise": "500000",
      "returnedPaise": "0",
      "netPaise": "-500000",
      "won": false,
      "settledAt": "2026-07-22T08:00:00.000Z"
    }
  ],
  "nextCursor": null
}
```

### `GET /api/rooms/{slug}/members/{userId}/reputation`

Creator reputation. **Load-bearing, not decoration:** the site has no power to make a creator pay out.
If they sit on ₹40,000, the app can only record that it happened. Reputation is the only enforcement
mechanism that exists — so surface it where it changes behaviour: next to their name when someone is
deciding whether to bet into their pool.

**200**

```json
{
  "user": { "id": "clx0user0001", "name": "Dave", "image": null },
  "betsCreated": 14,
  "betsSettled": 14,
  "settledPct": "100.0",
  "avgPayoutHours": "51.4",
  "avgPayoutLabel": "about 2 days",
  "disputesAgainst": 1,
  "disputesUpheld": 0,
  "outstandingPayoutCount": 0
}
```

`avgPayoutLabel` is pre-humanised server-side so every surface says it the same way.

---

## What T0 did not decide

Three gaps between PLAN.md's data model and what later tasks need. Flagged at the point of use above,
collected here so they're hard to miss. Per CLAUDE.md, whoever closes one fixes the code **and**
`.agent/PLAN.md` in the same commit.

| # | Gap | Owner |
| --- | --- | --- |
| 1 | ~~`Bet` has nowhere to **store locked odds**~~ — **Resolved by B6**: added `Bet.lockedOdds Json?`. | B6 |
| 2 | ~~`Room` has **no invite token**~~ — **Resolved by B3**: added `Room.inviteToken`. | B3 |
| 3 | ~~`Payout` can't distinguish a **win from a refund**~~ — **Resolved by B6**: added `Payout.kind` (`WIN \| REFUND`), set on every payout/refund B6 creates (lock-time void, no-winner void, and normal payout generation). | B6 |

Auth.js's `Account` / `Session` / `VerificationToken` tables and `User.emailVerified` are deliberately
absent from T0's schema — B3 owns auth and adds them in its own migration.
