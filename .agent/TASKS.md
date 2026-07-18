# JW Bets — Task Board

One task = one session. Each is self-contained: a cold session reading only the linked docs and the
task block should know exactly what to do.

---

## How to run a task

1. Open a **new Claude Code session** in this repo.
2. Enter **plan mode** (`Shift+Tab` until it says plan mode).
3. Paste the task's **Prompt** block verbatim.
4. Let it plan. Review the plan. Approve.
5. When it's done, tick the box in the index below and commit.

**One task per session.** Don't stack two tasks into one session.

**Every prompt already tells the session to read `.agent/IDEA.md` and `.agent/PLAN.md`.** Don't
re-explain the product in chat — if a session is confused, the docs are wrong; fix the docs.

---

## Parallelism

```
WAVE 0   T0                                  ← alone. blocks everything.
           │
WAVE 1   ┌─┴──────┬────────┬────────┐
         B1       B2       B3       F1
       (pool)  (lifecycle) (auth)  (design)
           │       │        │        │
WAVE 2     │       └───┬────┘     ┌──┴───┐
           │           B4         F2     F3
           │        (bet CRUD)  (rooms) (bet screen)
           └───────────┤                 │
WAVE 3                 B5             ┌──┴──┐
                  (contributions)     F4    F5
                       │                    │
WAVE 4                 B6                   F6
                  (money path)
                    ┌──┴──┐
WAVE 5             B7     B8
                       │
WAVE 6                 I1
```

**Critical path:** `T0 → B3 → B4 → B5 → B6 → B7 → I1`. Backend is the bottleneck; start **B3 first**,
it's the longest pole. Frontend (`T0 → F1 → F3 → F5 → F6`) finishes early and idles. That's expected.

**The safe pairing is one backend + one frontend session, always.** They're disjoint by construction —
backend owns `lib/` and `app/api/`, frontend owns the rest of `app/` — and meet only at `docs/API.md`.
Zero collision risk, no worktrees needed.

**Known collisions if you go wider:**

- **F4 and F5 both extend the bet detail screen.** Nominally parallel, realistically they'll fight.
  Run them back to back, or in separate worktrees.
- **F2 and F3 both live under `app/rooms/`.** Mild. F2 owns the room layout file outright.
- B1, B2, B3 genuinely don't collide — separate files, no shared surface.

**Don't chase four-way parallelism.** The bottleneck is your review capacity, not the model, and
shallow review on `lib/pool.ts` is how money goes missing.

---

## Index

| #      | Track    | Task                                 | Depends on | Done |
| ------ | -------- | ------------------------------------ | ---------- | ---- |
| **T0** | shared   | Scaffold, schema, API contract       | —          | [x]  |
| B1     | backend  | Pool math engine (pure)              | T0         | [x]  |
| B2     | backend  | Lifecycle state machine (pure)       | T0         | [x]  |
| B3     | backend  | Auth + rooms + membership            | T0         | [x]  |
| B4     | backend  | Bet CRUD + outcomes                  | B2, B3     | [x]  |
| B5     | backend  | Placing bets + contributions         | B1, B4     | [x]  |
| B6     | backend  | Reconcile + lock + resolve + payouts | B5         | [x]  |
| B7     | backend  | Disputes + void/refund               | B6         | [x]  |
| B8     | backend  | Leaderboard + history                | B6         | [x]  |
| F1     | frontend | Design system + app shell            | T0         | [x]  |
| F2     | frontend | Auth + room screens                  | F1         | [x]  |
| F3     | frontend | Bet detail screen                    | F1         | [x]  |
| F4     | frontend | Place-bet flow + UPI + odds preview  | F3         | [x]  |
| F5     | frontend | Creator console                      | F3         | [x]  |
| F6     | frontend | Disputes + leaderboard               | F5         | [x]  |
| **I1** | shared   | Integration — wire real API          | B7, B8, F6 | [ ]  |

---

# T0 — Scaffold, schema, API contract

**Blocks everything.** Both tracks branch from this. Run it alone, first.

### Prompt

```
Read .agent/IDEA.md and .agent/PLAN.md in full before planning anything.

Task T0: scaffold the project and define the contract both tracks build against.

Scope:
- Init Next.js (App Router, TypeScript, Tailwind) in this directory. Use the existing dir, don't nest.
- Add shadcn/ui, Prisma, Vitest. Wire the scripts in package.json.
- Write prisma/schema.prisma implementing the data model in .agent/PLAN.md exactly. Money is BigInt paise.
- Create the initial migration. Do NOT seed real data.
- Write lib/money.ts: paise<->rupee parse/format helpers. Pure. Tested.
- Write docs/API.md: every endpoint the frontend will call — path, method, request shape, response
  shape, error cases. This is the contract; frontend sessions mock against it. Cover: auth, rooms,
  bets (list/detail/create), contributions, reconcile, resolve, dispute, payouts, leaderboard.
- Write .env.example with every var needed.
- Set up a stub lib/db.ts prisma singleton.

Out of scope: any route handler implementation, any UI beyond what create-next-app generates,
the pool math (that's B1), auth wiring (that's B3).

Acceptance:
- `npm run dev` boots a page without errors.
- `npx prisma migrate dev` applies cleanly against a local/Neon Postgres.
- `npm test` runs and money.ts tests pass.
- docs/API.md is complete enough that a frontend dev could mock every screen from it alone.
```

---

# BACKEND TRACK

**Not sequential.** B1, B2 and B3 all fan out from T0 and are independent of each other — they only
converge at B4. B7 and B8 are independent of each other too. See Parallelism above.

## B1 — Pool math engine

The single most important task in the project. Pure functions, no DB, no framework.

### Prompt

```
Read .agent/IDEA.md and .agent/PLAN.md in full, especially "The money math" and "Invariants".

Task B1: implement lib/pool.ts. Pure functions only — no Prisma, no fetch, no Date.now().
Time and data are always passed in.

Scope:
- computeOdds(contributions, outcomes, opts { rakeBps, includeStatuses }) -> per-outcome decimal odds
  + pool totals. The SAME function serves indicative odds (PENDING+SENT+CONFIRMED) and final odds
  (CONFIRMED only) via includeStatuses. Do not write it twice.
- computePayouts(contributions, winningOutcomeId, opts { rakeBps }) -> per-user payout in paise.
  Use the largest-remainder method described in .agent/PLAN.md. Ties break on lowest userId.
- previewOdds(contributions, outcomes, { userId, outcomeId, amountPaise }) -> what the odds and this
  user's return WOULD be if this bet were placed. This powers the frontend's live preview.
- Handle every row in the .agent/PLAN.md edge-case table. Nobody-backed-the-winner returns a VOID/refund
  signal, not a crash or a divide-by-zero.

Testing is the deliverable, not an afterthought:
- Unit tests for every edge case in the table.
- A property test asserting `sum(payouts) === distributable` EXACTLY over randomly generated pools
  (vary bettor count, stake sizes, outcome count, rake on/off). This invariant is the whole point.
- A test proving no float ever enters the math (BigInt throughout).

Out of scope: anything touching the database, any API route, any UI.

Acceptance: `npm test` green. Coverage of lib/pool.ts is meaningful, not nominal.
```

## B2 — Lifecycle state machine

### Prompt

```
Read .agent/IDEA.md and .agent/PLAN.md in full, especially "Lifecycle".

Task B2: implement lib/lifecycle.ts. Pure. No DB.

Scope:
- effectiveStatus(bet, now) -> BetStatus. Status is COMPUTED from (stored status, now). A bet whose
  closesAt has passed reads CLOSED even if no job ran. Never rely on cron for correctness.
- canTransition(bet, to, actor, now) -> boolean + reason. Encodes the .agent/PLAN.md transition table.
- Guards, each individually tested:
  - no contributions after closesAt (server time authoritative)
  - reopen only legal CLOSED -> OPEN, and only before lock
  - creator cannot resolve while DISPUTED
  - VOID reachable from any pre-SETTLED state
  - only room admin resolves a dispute
- Tests covering every legal transition AND a representative set of illegal ones.

Out of scope: persisting anything, routes, cron jobs, UI.

Acceptance: `npm test` green. The transition table in .agent/PLAN.md and the code agree — if they diverge,
fix .agent/PLAN.md in the same commit.
```

## B3 — Auth + rooms + membership

### Prompt

```
Read .agent/IDEA.md and .agent/PLAN.md, plus docs/API.md for the contract you must satisfy.

Task B3: magic-link auth and the room container.

Scope:
- Auth.js (NextAuth) email provider. Magic link, no passwords. Session in DB.
- Route handlers per docs/API.md: create room, list my rooms, room detail, join via invite link,
  list members, promote/demote admin.
- Room slugs are URL-safe and shareable straight into WhatsApp.
- Authorization helper: assertRoomMember(userId, roomId) / assertRoomAdmin(...). EVERY room-scoped
  route uses it. A non-member must not be able to read a room's bets or amounts.
- Tests for the authz helper specifically — this is the thing that leaks money data if wrong.

Out of scope: bets, pools, payments, UI.

Acceptance: can sign in by email link, create a room, invite a second user, and the second user sees
the room. A third, non-member user gets 403 on every room route.
```

## B4 — Bet CRUD + outcomes

### Prompt

```
Read .agent/IDEA.md, .agent/PLAN.md, docs/API.md. lib/lifecycle.ts (B2) is done — use it, don't reimplement it.

Task B4: creating and reading bets.

Scope:
- Route handlers per docs/API.md: create bet (DRAFT), edit while DRAFT, publish (-> OPEN),
  list bets in a room, bet detail.
- N outcomes, 2 minimum, ordered, labels unique within a bet.
- Creator sets: title, description, resolutionCriteria (required — this is what prevents disputes),
  upiId, upiQrUrl, rakeEnabled/rakeBps, opensAt, closesAt, reconcileBy, eventAt.
- Validate the timeline: opensAt < closesAt <= reconcileBy, and eventAt is sane relative to closesAt.
- Every mutation writes an AuditLog row.
- Bet detail response includes effectiveStatus computed via lib/lifecycle.ts.

Out of scope: placing bets (B5), reconciliation (B6), UI.

Acceptance: a room member can create, publish, and read a bet with 4 outcomes. Non-members 403.
Timeline validation rejects a bad ordering with a useful message.
```

## B5 — Placing bets + contributions

### Prompt

```
Read .agent/IDEA.md, .agent/PLAN.md, docs/API.md. lib/pool.ts (B1) and lib/lifecycle.ts (B2) are done — use them.

Task B5: putting money in.

Scope:
- POST contribution: (bet, outcome, amountPaise). Creates Position if none exists for
  (bet, user, outcome), then appends a Contribution row — NEVER mutates an existing one. Top-ups are
  new rows. Re-read .agent/PLAN.md "Why Contribution is separate from Position" before designing this.
- Mark-sent: bettor flags they've paid over UPI (PENDING -> SENT).
- Reject any contribution after closesAt, using SERVER time via lib/lifecycle.ts.
- Bet detail now returns indicative odds via lib/pool.ts (PENDING+SENT+CONFIRMED) — and the response
  must carry an explicit `provisional: true` flag so the UI can't accidentally present it as final.
- Odds preview endpoint backing the frontend's live "if you bet X you'd get Y" — wraps previewOdds().
- AuditLog every contribution.

Out of scope: confirming payment (B6), lock, resolution, UI.

Acceptance: two users bet on different outcomes, indicative odds move correctly and are flagged
provisional. A contribution one second after closesAt is rejected. A top-up creates a second row and
the position total is the sum.
```

## B6 — Reconcile, lock, resolve, payouts

The money-critical path. Take it slowly.

### Prompt

```
Read .agent/IDEA.md, .agent/PLAN.md, docs/API.md in full. lib/pool.ts and lib/lifecycle.ts are done — use them.

Task B6: the reconciliation window, pool lock, and payout.

Scope:
- Creator reconcile view: every contribution on their bet with status, so they can eyeball their UPI
  notifications and toggle. Show who's outstanding.
- Confirm payment (SENT|PENDING -> CONFIRMED). Only the bet creator. CONFIRMED is IMMUTABLE — a
  correction is a new row plus an AuditLog entry, never an edit.
- Lock: at reconcileBy (or creator action), all unconfirmed contributions -> VOID, bet -> LOCKED,
  final odds computed from CONFIRMED only and STORED on the bet. Locked odds never recompute.
- Resolve: creator picks winningOutcomeId -> RESOLVED, sets disputeWindowEndsAt. Provisional.
- Payout generation: after the dispute window closes with no dispute, generate Payout rows via
  lib/pool.ts computePayouts. If the winning pool is empty -> VOID + refund all, no rake.
- Creator marks payout SENT; the WINNER marks it CONFIRMED. Never the creator — otherwise people
  confirm their own debts paid. All payouts confirmed -> SETTLED.
- Wrap lock and payout generation in a DB transaction. Assert sum(payouts) == distributable before
  committing; abort if not.

Out of scope: disputes (B7), leaderboard (B8), UI.

Acceptance: full path works end to end — 4 bettors, 1 doesn't pay and is voided at lock, odds shift
accordingly, winner declared, payouts generated and they sum EXACTLY to the distributable pool.
```

## B7 — Disputes + void/refund

### Prompt

```
Read .agent/IDEA.md ("Disputes") and .agent/PLAN.md. B6 is done.

Task B7: the trust backstop.

Scope:
- Raise dispute: any member with a position in the pool, only during disputeWindowEndsAt.
  Freezes the bet -> DISPUTED. Payout generation must not run while frozen.
- Room admin resolves: UPHELD -> VOID + refund all; REJECTED -> back to RESOLVED, window restarts
  or expires (pick one, document it in .agent/PLAN.md).
- Void + refund: refunds return CONFIRMED contributions at face value. NO rake on refunds — void
  means everyone is made whole. Re-read the .agent/PLAN.md edge-case table.
- Creator-initiated void is itself disputable on the same terms — it's a get-out-of-jail card
  otherwise.
- AuditLog everything, with actor.

Out of scope: UI, notifications.

Acceptance: a dispute freezes payout. Admin upholds -> everyone refunded exactly what they put in.
Admin rejects -> payouts proceed. A creator cannot resolve or pay out while DISPUTED.
```

## B8 — Leaderboard + history

### Prompt

```
Read .agent/IDEA.md and .agent/PLAN.md. B6 is done.

Task B8: the thing people will actually open the app for.

Scope:
- Per-room leaderboard: lifetime P&L in paise, bets placed, win rate, biggest single win, worst call.
- Computed from SETTLED bets only. Never count provisional or disputed money.
- Personal history: my positions across bets, with outcome and P&L.
- Creator reputation stats: bets created, % settled, average time from RESOLVED to all-payouts-
  CONFIRMED. The site can't force a creator to pay out — reputation is the only enforcement there is,
  so this is load-bearing, not decoration.
- Cache if it's slow, but correctness first. 20 users is not a scale problem.

Out of scope: UI, charts.

Acceptance: leaderboard sums match the payout rows. A disputed/void bet contributes nothing to P&L.
```

---

# FRONTEND TRACK

Runs in **parallel** with backend. Build against `docs/API.md` and mocks — do not wait for real endpoints.

## F1 — Design system + app shell

### Prompt

```
Load the `frontend-design` skill FIRST, before planning. Then read .agent/IDEA.md and .agent/PLAN.md.

Task F1: the visual foundation. Everything F2-F6 builds inherits from this, so the aesthetic
direction gets decided here or it gets decided by accident.

The brief, so you don't have to invent one:
- Subject: a private betting book for one friend group of ~20. Not a product, not a startup.
  It has the character of a shared ledger someone keeps — a tab behind a bar, a notebook.
- Audience: 15-20 mates in India who all know each other. Zero onboarding needed, zero persuasion.
  Nobody is being sold anything. There is no landing page and never will be.
- The page's single job: make it obvious what you're in for and whether the number is real yet.
- Money is in rupees, the stakes are real, and the tone is mates giving each other stick — not
  a sportsbook trying to separate you from your wallet.

Phone-first: design at 390px and scale UP, never the reverse. Used one-handed, in a pub, at night,
probably slightly drunk, in the 30 seconds before a match starts.

Note on direction: dark is defensible here, but the skill flags "near-black + one bright acid accent"
as a default AI look — and it's ALSO the exact house style of every real betting app, so it'd read as
generic twice over. If you land on dark, get there for a reason you can state, and don't spend the
freedom on that. The interesting tension in this brief is ledger/notebook vs. live-odds-board; that's
worth more than neon.

Scope:
- Tailwind theme + shadcn/ui setup, derived from the token system the skill has you plan.
- App shell: nav, room switcher, auth state.
- The money component: formats BigInt paise as ₹ correctly. Indian digit grouping (₹1,20,000 not
  ₹120,000). Every rupee figure in the app goes through it. No exceptions.
- The PROVISIONAL treatment: a visual language for indicative odds — greyed, tagged, obviously soft.
  Read the "Live odds are indicative only" section of .agent/IDEA.md and take it seriously. If a number sits
  next to someone's money they WILL believe it, so provisional must look provisional at a glance.
- Countdown component: live ticking, to closesAt. Shows both absolute date/time AND relative countdown.
- Status badge component for every BetStatus in .agent/PLAN.md.
- A /kitchen-sink route rendering every component in every state. This is how later sessions see what
  already exists instead of rebuilding it.

- Write docs/DESIGN.md: the token system (palette as named hex, type roles, spacing scale, the
  signature element) and one line on WHY, per axis. F2-F6 run in later sessions with none of your
  context — this file is the only reason they won't quietly reinvent the design. Treat it as a
  deliverable, not notes.

Out of scope: real data, API calls, actual screens.

Acceptance: /kitchen-sink shows every component. Money formats correctly for ₹1, ₹1,00,000 and
₹1,23,45,678. Provisional vs final odds are unmistakably different at a glance on a phone.
docs/DESIGN.md is complete enough that a session which never spoke to you could build F3 on-direction.
```

## F2 — Auth + room screens

### Prompt

```
Read docs/DESIGN.md (F1's direction — follow it), .agent/IDEA.md, .agent/PLAN.md, docs/API.md. F1 is done — USE the
components in /kitchen-sink, don't rebuild.

Task F2: getting in and finding your room.

Scope:
- Magic link sign-in. One field, one button, a "check your email" state. No passwords anywhere.
- Room list, room detail (bets inside it), create room, invite link with a copy button that produces
  something you'd happily paste into WhatsApp.
- Member list with admin badges.
- Empty states that aren't depressing — a room with no bets should invite you to make one.

Mock the API per docs/API.md. Do not wait for the backend.

Acceptance: full click-through on a 390px viewport. Every state (loading, empty, error) is designed,
not a spinner and a shrug.
```

## F3 — Bet detail screen

The main screen of the product.

### Prompt

```
Load the `frontend-design` skill FIRST. Then read docs/DESIGN.md (F1 set the direction — follow it,
don't relitigate it) and .agent/IDEA.md and .agent/PLAN.md IN FULL. Use the components in /kitchen-sink.

Task F3: the screen people stare at. Get this right and the app works. This is where F1's signature
element has to earn its keep, or be cut.

Scope:
- The outcome table: each outcome as a row — label, pool total, bettor count, odds, and who's in it.
  Everything is public: amounts, names, positions. Read the "Fully open" decision in .agent/IDEA.md.
- Odds are PROVISIONAL while OPEN and must look it. At LOCKED they become real, and that reveal
  should feel like the real one — it's the payoff for the whole reconciliation phase. Make the
  transition land.
- The four timestamps, legibly: opens, closes (countdown), event, resolution. Plus reconcileBy during
  CLOSED.
- Render every BetStatus differently. A CLOSED bet awaiting reconciliation must not look like an OPEN
  one — the difference is whether your money is still moving.
- My position panel: what I'm in for, on what, what I'd get at current odds (flagged provisional).
- Payment status visibility: who's outstanding. The red dot does the chasing so nobody has to nag in
  the group chat.
- Resolution criteria displayed prominently. It's what prevents the argument.

Mock the API per docs/API.md.

Acceptance: renders correctly in EVERY BetStatus. On a phone, you can tell at a glance whether odds
are provisional or final, and whether you still owe money.
```

## F4 — Place-bet flow + UPI + odds preview

### Prompt

```
Read docs/DESIGN.md, .agent/IDEA.md, .agent/PLAN.md, docs/API.md. F3 is done.

Task F4: putting money in, from a phone, in a pub, in under 20 seconds.

Scope:
- Pick outcome -> enter amount -> live preview. As they TYPE, show the pool WITH their money in it:
  "₹2,000 on Chelsea → pool becomes ₹27,000, you'd get back ~₹6,400". Recalculating as they type is
  what makes it click that they are moving their own odds. Back it with the preview endpoint (B5).
- Be honest in the preview: this is an ESTIMATE and it moves. Read "Live odds are indicative only"
  in .agent/IDEA.md.
- Then: show the creator's UPI ID and QR. Tap-to-copy the UPI ID. The QR should be scannable from
  another phone.
- Then: "I've sent it" -> marks SENT. Make clear this is a claim, not proof — the creator confirms.
- Top-up flow: same screen, but shows the existing position and the resulting merged total. Read the
  "Top-ups merge into one position" decision — ₹5,000 + ₹2,000 is ONE ₹7,000 position, not two bets.
- Hard-stop the UI at closesAt, but never trust the client clock — the server rejects late bets and
  the UI must handle that rejection gracefully rather than pretending it worked.

Acceptance: place a bet, top up, both on a 390px screen. Preview math matches lib/pool.ts previewOdds
exactly. Late bet shows a real error, not a silent failure.
```

## F5 — Creator console

### Prompt

```
Read docs/DESIGN.md, .agent/IDEA.md, .agent/PLAN.md, docs/API.md. F3 is done.

Task F5: the creator's job, made bearable.

Scope:
- Reconcile screen: the ~20 confirmations per bet. This is the ONGOING COST that most likely kills
  this app in month two (.agent/IDEA.md says so explicitly). Design it like that's true. One thumb, one
  pass, no scrolling back and forth. Bulk confirm. Sort by outstanding.
- Lock: show the before/after — who got voided, how the odds shifted. The creator should understand
  what they just did to everyone's payout before they commit.
- Resolve: pick the winner. Show the resolution criteria they wrote back to them. Confirm dialog
  spelling out that it's provisional and disputable.
- Payout screen: computed payouts, mark each SENT. Make clear the WINNER confirms receipt, not them.
- Void/refund and reopen: destructive, so treat them as such. Reopen is only legal before lock.
- Creator's own timeline controls: manual close button.

Acceptance: reconcile 20 bettors on a phone without rage. Every destructive action confirms first
and says what it will do to other people's money.
```

## F6 — Disputes + leaderboard

### Prompt

```
Read docs/DESIGN.md, .agent/IDEA.md, .agent/PLAN.md, docs/API.md. F5 is done.

Task F6: the backstop and the fun.

Scope:
- Raise dispute: available during the window to anyone with a position. Requires a reason. Explain
  plainly that it freezes payout and goes to the room admin.
- Disputed state on the bet screen: unmissable. Frozen money needs to look frozen.
- Admin dispute queue: the dispute, the bet, the criteria, uphold/reject with consequences spelled out.
- Leaderboard: lifetime P&L, win rate, biggest win, worst call. This might be the thing people
  actually open the app for — make it fun, not a table dump.
- Creator reputation on their bets: "settled 14/14, avg payout 2 days". Reputation is the only
  enforcement the app has (.agent/IDEA.md), so surface it where it changes behaviour: when someone is
  deciding whether to bet into that person's pool.

Acceptance: dispute flow works end to end on a phone. Leaderboard is something you'd screenshot into
the group chat.
```

---

# I1 — Integration

### Prompt

```
Read .agent/IDEA.md, .agent/PLAN.md, docs/API.md. All backend and frontend tasks are done.

Task I1: replace every frontend mock with the real API and prove the whole thing works.

Scope:
- Swap mocks for real endpoints. Reconcile any drift between docs/API.md and what B3-B8 actually
  built — fix the CODE to match the contract where reasonable, and API.md where the code is right.
- End-to-end walkthrough with 4+ users on one bet: create -> publish -> bets placed -> one person
  doesn't pay -> close -> reconcile -> void the non-payer -> lock -> odds shift -> resolve ->
  dispute window -> payouts -> winners confirm -> SETTLED.
- Then the same, but the dispute is raised and upheld -> everyone refunded exactly their stake.
- Verify the invariants from .agent/PLAN.md hold against the REAL database, not just unit tests. Especially:
  sum(payouts) == distributable.
- Deploy to Vercel + Neon. Real magic link email delivery.

Acceptance: both walkthroughs pass against a deployed instance on a real phone. Money math is exact
to the paise.
```

---

## Unowned gap: QR upload + UPI ID entry

No F-task builds a bet-creation form (F1–F6 are design system, auth/rooms, bet detail, place, creator
console, disputes/leaderboard) — so nothing produces `upiId` / `upiQrUrl`. `lib/bets.ts` (B4's
`upiQrUrl = hasOwn(body, "upiQrUrl") ? parseOptionalString(body.upiQrUrl, "upiQrUrl", 1000) : …`) takes
`upiQrUrl` as a plain URL string with no storage or upload behind it. F4 (place-bet flow) consumes
`upiId` + `upiQrUrl` and renders them — it deliberately does not build the upload flow, since that
belongs on a bet-creation form no task currently owns. Someone must add: a form field for `upiId`, an
image upload for the QR (with actual storage — S3/Vercel Blob/etc — since today it's just a string with
nothing behind it), and (per F4's risk #10) a `next/image` `remotePatterns` entry once the URL is a real
external host rather than a `/public` path. Until this exists, every real bet ships with
`upiQrUrl: null` — the "no QR" path F4 already renders as the default.

## Adding tasks

Match the shape: **Prompt / Scope / Out of scope / Acceptance**. If a task can't state its acceptance
in one testable sentence, it's too big — split it.
