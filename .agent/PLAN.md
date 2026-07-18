# JW Bets — Technical Plan

Read [IDEA.md](./IDEA.md) first. This document assumes those decisions and does not re-argue them.

---

## Stack

| Layer    | Choice                          | Why                                                        |
| -------- | ------------------------------- | ---------------------------------------------------------- |
| Framework| Next.js (App Router, TypeScript)| One repo, one deploy; `/api` is a clean session boundary   |
| DB       | Postgres (Neon or Supabase)     | Free tier is ample for 20 people; real transactions        |
| ORM      | Prisma                          | Typed schema, migrations, `BigInt` for money               |
| Auth     | Auth.js (NextAuth) email provider| Magic link, no passwords, one tap from WhatsApp           |
| UI       | Tailwind + shadcn/ui            | Mobile-first, fast, no design bikeshedding                 |
| Tests    | Vitest                          | Pool math is pure and must be tested hard                  |
| Deploy   | Vercel                          | Zero-config for this stack                                 |

**Phone-first.** People place bets at the pub, not at a desk. Every screen is designed at 390px and
scaled up, never the reverse.

---

## Architecture

```
jw-bets/
  app/
    (auth)/               # magic link sign-in
    rooms/[roomSlug]/     # room shell, bet list, leaderboard
      bets/[betId]/       # bet detail — the main screen
    api/                  # route handlers (backend sessions own this)
  lib/
    pool.ts               # THE ENGINE — pure, no DB, no framework
    lifecycle.ts          # bet state machine — pure
    money.ts              # paise formatting/parsing
    db.ts                 # prisma client singleton
  prisma/
    schema.prisma
  docs/
    API.md                # contract between backend + frontend sessions (T0)
    DESIGN.md             # design direction + token system (F1)
  test/
```

**The critical boundary:** `lib/pool.ts` and `lib/lifecycle.ts` are **pure functions**. No Prisma, no
`fetch`, no `Date.now()` — time is always passed in. This is what makes the money math testable and is
non-negotiable.

---

## Data model

Money is **`BigInt` paise**. Never float, never rupees. See Gotchas.

### Core entities

```
User            id, email, emailVerified, name, image, createdAt
                # + Auth.js adapter tables: Account, Session, VerificationToken (B3, magic link + DB sessions)
Room            id, slug, name, inviteToken, createdById, createdAt
                # inviteToken (B3): the invite is a token, not the bare slug — @unique @default(cuid())
RoomMember      roomId, userId, role(MEMBER|ADMIN), joinedAt      @@unique([roomId, userId])

Bet             id, roomId, creatorId, title, description,
                resolutionCriteria,           # what counts as the answer — set up front
                upiId, upiQrUrl,              # creator's, per-bet
                rakeEnabled(false), rakeBps(0),
                opensAt, closesAt, reconcileBy, eventAt,
                status, lockedAt, resolvedAt, winningOutcomeId,
                disputeWindowEndsAt, voidedAt, voidReason,
                lockedOdds(Json?)             # B6: final odds, computed once at lock, STORED.
                                              # Never recomputed. Money is stringified paise
                                              # inside the Json — BigInt has no JSON form.

Outcome         id, betId, label, sortOrder                        @@unique([betId, label])

Position        id, betId, userId, outcomeId                       @@unique([betId, userId, outcomeId])
                # the aggregate. A user's total on one outcome.

Contribution    id, positionId, amountPaise, status,
                placedAt, sentAt, confirmedAt, voidedAt
                # ONE UPI TRANSFER. Top-ups are new rows, not mutations.

Payout          id, betId, userId, amountPaise, status, sentAt, confirmedAt,
                kind(WIN|REFUND)              # B6: a refund on a VOID bet is not a win —
                                              # B8's P&L depends on this.
Dispute         id, betId, raisedById, reason, status, createdAt, resolvedAt, resolvedById,
                raisedAgainst(BetStatus), resolutionNote
                # B7: raisedAgainst is RECORDED, not derived — raising a dispute flips
                # the bet to DISPUTED, destroying the evidence of what was frozen.
                # resolutionNote is the admin's reasoning, the most valuable text in
                # the audit trail.
AuditLog        id, betId, actorId, action, payload(Json), createdAt
```

### Why Contribution is separate from Position

A top-up is a **separate UPI transfer** and needs its own confirmation. Modelling each transfer as an
immutable row buys three things:

1. **Partial voiding falls out for free.** Paid the ₹5,000 but not the ₹2,000 top-up? Only the ₹2,000
   voids. The position survives at ₹5,000. This is correct behaviour and you get it without special-casing.
2. **Audit trail.** Money apps need an append-only record, not a mutable balance.
3. **Position total is derived**, never stored: `sum(contributions where status = CONFIRMED)`.

### Enums

```
BetStatus       DRAFT → OPEN → CLOSED → LOCKED → RESOLVED → SETTLED
                            ↘ VOID (from any pre-SETTLED state)
                                       ↘ DISPUTED → (back to RESOLVED | VOID)

ContribStatus   PENDING → SENT → CONFIRMED
                       ↘ VOID          (unpaid at reconcileBy, or bet voided)

PayoutStatus    PENDING → SENT → CONFIRMED
PayoutKind      WIN | REFUND     # B6: distinguishes winnings from a void/dispute refund
DisputeStatus   OPEN → UPHELD | REJECTED
```

---

## Lifecycle

The whole product is this state machine. `lib/lifecycle.ts` owns it.

| Status     | Meaning                          | Who acts        | What's allowed                         |
| ---------- | -------------------------------- | --------------- | -------------------------------------- |
| `DRAFT`    | Being written                    | creator         | edit everything                        |
| `OPEN`     | `opensAt` passed, taking bets    | anyone in room  | place, top up, pay, confirm            |
| `CLOSED`   | `closesAt` passed — no new money | creator         | **reconcile only**; unpaid → VOID      |
| `LOCKED`   | Reconciled. **Odds are real.**   | nobody          | wait for the event                     |
| `RESOLVED` | Winner declared — *provisional*  | pool members    | dispute window open                    |
| `SETTLED`  | All payouts confirmed            | —               | terminal. There is no `settledAt` column — settlement time is derived as `max(payout.confirmedAt)`, since that's exactly when the last money moved. B8 reputation and history read it this way. |
| `DISPUTED` | Frozen by a flag                 | an admin who isn't the creator | uphold → target, reject → target (see B7 below) |
| `VOID`     | Refund everyone                  | —               | terminal, **unless pending** (B7) — see below |

Transitions are driven by **time + explicit action**, never by cron alone. A status is computed from
`(stored status, now)` so a bet whose `closesAt` has passed reads as `CLOSED` even if nothing ran.

### What time may and may not derive

`effectiveStatus` derives a transition **only when it needs no side effects**. `OPEN → CLOSED` at
`closesAt` qualifies: the deadline passing *is* the whole event, and nothing has to be computed for it
to be true.

Nothing else qualifies. `CLOSED → LOCKED` is **work** — it voids unconfirmed contributions and computes
and stores the final odds. If the clock alone made a bet read `LOCKED`, the bet would claim its odds
were real when nothing had computed them, which is the one lie this app must never tell. Same for
`RESOLVED → SETTLED`: that's a fact about payout rows, not about time. So `CLOSED` is where a bet waits
until someone actually locks it, however long that is.

### The transition table

`from` is always the **effective** status. `lib/lifecycle.ts` encodes exactly this; if they ever
disagree, one of them is a bug.

| From       | To         | Who                            | Guard                                                        |
| ---------- | ---------- | ------------------------------ | ------------------------------------------------------------ |
| `DRAFT`    | `OPEN`     | creator                        | `closesAt` must still be in the future                        |
| `OPEN`     | `CLOSED`   | creator                        | manual early close — the "stop, now" button                   |
| `OPEN`     | `CLOSED`   | *time*                         | automatic at `closesAt`; no action, no cron                   |
| `CLOSED`   | `OPEN`     | creator                        | **only before lock** (`lockedAt` unset), and see reopen below |
| `CLOSED`   | `LOCKED`   | creator, or anyone once `reconcileBy` has passed | see lock authorization below                |
| `LOCKED`   | `RESOLVED` | creator                        | provisional; sets `disputeWindowEndsAt`                       |
| `RESOLVED` | `DISPUTED` | any member with **CONFIRMED** stake | only while `disputeWindowEndsAt` is in the future        |
| `VOID` (**pending** only) | `DISPUTED` | any member with CONFIRMED stake | same gate as above — see "A creator's void is provisional too" |
| `RESOLVED` | `SETTLED`  | *system*                       | every `Payout` on the bet is `CONFIRMED`                       |
| `DISPUTED` | `RESOLVED` | an admin who isn't the creator | reject (raised against `RESOLVED`) or uphold (raised against a pending `VOID`) — see `disputeTarget` below |
| `DISPUTED` | `VOID`     | an admin who isn't the creator | uphold (raised against `RESOLVED`) or reject (raised against a pending `VOID`) |
| any pre-`SETTLED` | `VOID`  | creator (admin, from `DISPUTED`) | blocked by a dispute freeze; **also blocked once any `Payout` row exists** — `CONFIRMED` payouts are immutable |
| `SETTLED` / `VOID` (**mechanical**, not pending) | —      | —                              | terminal, nothing leaves                                      |

Whether the actor is in the room at all is **not** a lifecycle question — `assertRoomMember` (B3) gates
that first. Nor is whether a disputer holds a position (B7). Those are data lookups; this is state.

**Lock authorization.** Before `reconcileBy`, locking is the creator's call — they're still confirming
payments. After it, the deadline has authorized it and *anyone's* request may carry it out, because
locking is then mechanical and deterministic: unconfirmed money voids, odds compute from what's left.
This is what stops a missed cron run from stranding a bet in `CLOSED` forever. Correctness never
depends on a scheduler having fired.

**Reopen.** Manual close and reopen are creator actions; reopen is only legal `CLOSED → OPEN` before
lock, because reopening a locked pool would rewrite odds people already saw as final. A reopen must
also leave `closesAt` in the future — otherwise the bet reads `CLOSED` again the instant it opens, and
the creator gets a no-op that looks like it worked. Early-close-then-reopen needs no new deadline (the
common case); a postponement does. (`lib/lifecycle.ts` takes it as `newClosesAt`.)

**A dispute freeze outranks the creator.** While `DISPUTED`, the creator can neither resolve nor void —
void-and-refund is a get-out-of-jail card otherwise (IDEA.md), so it's frozen on the same terms as
resolution. The creator check runs **before** the admin check: a creator who is also a room admin is
still the person holding the money, and an admin hat doesn't change whose money it is. Letting them
adjudicate their own dispute would quietly reinstate the exact thing the backstop exists to prevent.

> **A real risk, shipped anyway (B7).** A dispute on a bet created by the room's **only** admin has
> nobody to settle it, and the bet parks at `DISPUTED` — payouts blocked, no timeout, no auto-expiry.
> That's the shipped behaviour, not a gap: auto-resolving after N days is the same failure as letting
> the creator adjudicate, only slower. The workaround is `PATCH /api/rooms/{slug}/members/{userId}` to
> promote a second admin, which already refuses to leave a room with zero admins for exactly this
> reason. **The wrong fix is relaxing creator-first.**

### B7 — the trust backstop: disputes and a disputable void

Any member with **CONFIRMED** stake in the pool can raise a dispute during the 24h window — freezing
the bet to `DISPUTED` — and a room admin who isn't the creator adjudicates. `disputeTarget(raisedAgainst,
decision)` is the whole polarity rule:

|               | `UPHELD`                                | `REJECTED`                          |
| ------------- | ---------------------------------------- | ------------------------------------ |
| `RESOLVED`    | → `VOID`, refunds now                    | → `RESOLVED`, payouts may proceed    |
| `VOID`        | → `RESOLVED` — void reversed, no refunds | → `VOID`, refunds now                |

`raisedAgainst` is **recorded on the Dispute row, not derived** — by the time an admin reads it the bet
is already `DISPUTED`, and the prior status is gone.

**A rejected dispute expires the window immediately** (`disputeWindowEndsAt: now`, on every branch, both
`UPHELD` and `REJECTED`). The admin adjudicated the resolution against the criteria, not merely the one
complainant — that verdict is about the bet, not the complaint — and it closes an infinite re-freeze
griefing loop where a second member re-disputes the instant the first is rejected.

**A creator's void is provisional too — VOID has a pending state.** `POST /api/bets/{betId}/void` sets
`VOID` + `voidedAt` + a **fresh 24h `disputeWindowEndsAt`**, and writes no refund rows. Otherwise
void-and-refund is a get-out-of-jail card: a creator who dislikes where the pool landed could delete the
bet's result outright, with no backstop at all. Refunds land only once the window closes clean
(`finalizePendingVoid`, called from `POST /api/bets/{betId}/payouts` when the bet is `VOID`). An upheld
dispute against a pending void reverses it back to `RESOLVED` — no refunds, `winningOutcomeId` and
`lockedOdds` untouched, so the creator's next `POST /payouts` pays winners exactly as if the void had
never happened.

**Void is blocked once any `Payout` row exists** (`INVALID_TRANSITION`) — matches "`CONFIRMED` payouts
are immutable". Mechanical voids (lock-time, no-winner) stay immediate and non-disputable — they're
computed from data, not judgment, so there's nothing to adjudicate.

**The discriminator between a mechanical and a pending void is `disputeWindowEndsAt` — reused, not a new
column.** A void is *pending* iff that field is in the future (`isPendingVoid` in `lib/lifecycle.ts`):
`null` at a mechanical void, `now` for an upheld dispute or a rejected pending void (both finalize
immediately), `now + 24h` for a creator's fresh void. One line captures the invariant: a void is final
unless the actor who wrote it left the window open. A separate `voidDisputableUntil` column would be a
second source of truth for the same fact and could drift from it.

**The dispute window is 24 hours**, fixed, from `resolvedAt`. No earlier doc set a duration; B6 decided
this and put it in one place — `DISPUTE_WINDOW_MS` in `lib/payouts.ts` — so the person holding the money
can't shorten the window on the bet where objecting matters most, and B7 has one obvious knob if it ever
needs to change.

---

## The money math

`lib/pool.ts`. Pure. This is the part that must be exactly right.

### Odds

```
pool          = Σ contributions across all outcomes
rake          = rakeEnabled ? pool * rakeBps / 10000 : 0
distributable = pool - rake
odds(outcome) = distributable / Σ(outcome)          # decimal odds
```

**Indicative odds** (while OPEN) count `PENDING + SENT + CONFIRMED`. Decorative. Label them.
**Final odds** (at LOCK) count `CONFIRMED` only. These are the real ones.

The same function computes both — it takes the set of statuses to include. Don't write it twice.

### Payouts

```
payout(user) = distributable * stake(user) / Σ(winning outcome)
```

**Rounding is a correctness issue, not a detail.** Integer division loses paise, and lost paise means
the creator pays out less than they hold, or more. Use the **largest-remainder method**:

1. Compute each payout as an exact rational.
2. Floor each to paise.
3. Distribute the leftover paise, one each, to the largest fractional remainders (ties → lowest userId,
   so it's deterministic and testable).

**Invariant, must be a test:** `Σ payouts == distributable`, exactly, always. Property-test it with
random pools.

### Edge cases — all of these are real, none are hypothetical

| Case                              | Behaviour                                              |
| --------------------------------- | ------------------------------------------------------ |
| Nobody backed the winning outcome | **VOID, refund everyone.** Refunds ignore rake.        |
| Only one outcome had money, wins  | Everyone gets their stake back minus rake. Legal, dull.|
| Winning pool = whole pool         | Same as above.                                         |
| One bettor total                  | Refund. A pool of one isn't a bet.                     |
| All contributions void at lock    | VOID.                                                  |
| Rake > 0 on a refund              | Rake is **not** taken on refunds. Void = made whole.   |

---

## Invariants

Enforce in code, assert in tests:

1. Money is `BigInt` paise. No float touches a rupee value, ever.
2. `Σ payouts == distributable` exactly.
3. A `CONFIRMED` contribution is immutable. Corrections are new rows, not edits.
4. No new contributions after `closesAt`. Server-time authoritative, never trust the client clock.
5. Odds displayed while `OPEN` are always rendered as provisional.
6. A creator cannot resolve past a `DISPUTED` freeze — nor void past one, nor adjudicate their own
   dispute even wearing an admin hat (creator-check runs before the admin-check, always).
7. Every state transition writes an `AuditLog` row.
8. A void is final unless the actor who wrote it left the window open (`isPendingVoid`, B7).
9. Refunds are always face value, rake ignored — `lib/refunds.ts` is the one place this is written.

---

## Build order

```
        ┌─────────────┐
        │  T0  Schema │  ← both tracks branch from here
        │   + API.md  │
        └──────┬──────┘
        ┌──────┴──────┐
   BACKEND        FRONTEND
   B1 → B2 → B3 → B4 → B5 → B6      F1 → F2 → F3 → F4 → F5
```

**T0 is the contract.** It defines the schema and `docs/API.md` so both tracks can run in parallel —
frontend builds against mocks, backend fills them in. Nothing else starts until T0 lands.

**B1 (pool engine) comes before any API work.** It's pure, it has no dependencies, and everything else
is worthless if it's wrong.

See [TASKS.md](./TASKS.md) for session-sized units.

---

## Deferred

Explicitly not in the first build: push notifications, recurring/season-long bets, CSV export,
multi-currency, any payment integration.

(Creator reputation stats shipped in B8 — `docs/API.md` already specifies the endpoint, and reputation
is the app's only enforcement lever, so it earned its place in the first build.)
