# JW Bets

Private pari-mutuel betting ledger for a ~20-person friend group. Next.js + Prisma + Postgres.

**The site never touches money.** People pay each other over UPI; this app records what happened.
Every rupee figure is a record, not a transaction.

## Docs

- [.agent/IDEA.md](./.agent/IDEA.md) — the product and **why each decision was made**. Read before
  changing behaviour.
- [.agent/PLAN.md](./.agent/PLAN.md) — architecture, data model, the money math, invariants.
- [.agent/TASKS.md](./.agent/TASKS.md) — session-sized tasks. One task per session, in plan mode.
- `docs/API.md` — the contract between backend and frontend sessions (written by T0).
- `docs/DESIGN.md` — the design direction and token system (written by F1). Frontend tasks follow it
  rather than re-deciding. Load the `frontend-design` skill before any visual work.

## Commands

First run: `cp .env.example .env && npm run db:up && npx prisma migrate dev`.

| Command                 | Description                    |
| ----------------------- | ------------------------------ |
| `npm run db:up`         | Start local Postgres (Docker)  |
| `npm run dev`           | Dev server                     |
| `npm test`              | Vitest                         |
| `npm run build`         | Production build               |
| `npx prisma migrate dev`| Apply schema changes           |
| `npx prisma studio`     | Inspect the DB                 |

Prisma 7 gotchas, since they aren't what you remember: the client is generated to
`lib/generated/` (not `node_modules`, so `npm install` regenerates it via postinstall),
the datasource URL lives in `prisma.config.ts` rather than `schema.prisma`, and `.env`
is not auto-loaded.

## Architecture

```
app/            # routes; app/api/ is backend-owned, everything else frontend-owned
lib/pool.ts     # the money engine — PURE, no DB, no framework
lib/lifecycle.ts# bet state machine — PURE
lib/money.ts    # paise <-> rupee
prisma/schema.prisma
docs/API.md     # backend/frontend contract
```

## Gotchas

These are non-obvious and cause real bugs. Full detail in `.agent/PLAN.md`.

- **Money is `BigInt` paise. Never float, never rupees.** A float in a rupee value is a bug, always.
- **`lib/pool.ts` and `lib/lifecycle.ts` are pure.** No Prisma, no `fetch`, no `Date.now()` — time is
  passed in. This is what makes the math testable. Don't "just add" a DB call.
- **`sum(payouts) === distributable`, exactly.** Integer division loses paise. Use the largest-remainder
  method (`.agent/PLAN.md`). This invariant is property-tested; if you break it, money vanishes.
- **Odds while a bet is OPEN are provisional and must be rendered as such.** Real odds exist only after
  pool lock. See "Live odds are indicative only" in `.agent/IDEA.md`.
- **`CONFIRMED` contributions and payouts are immutable.** Corrections are new rows, never edits.
- **Top-ups are new `Contribution` rows, not mutations of a `Position`.** Position total is derived by
  summing confirmed contributions. Partial voiding depends on this.
- **Server time is authoritative for `closesAt`.** Never trust the client clock.
- **Nobody backed the winner** is routine, not an edge case: void and refund, and no rake on refunds.
- **Bet status is computed from `(stored status, now)`**, not set by cron. A bet past `closesAt` reads
  `CLOSED` even if nothing ran.

## Workflow

- Tasks come from `.agent/TASKS.md`, one per session, started in plan mode.
- Backend and frontend tracks run in **parallel sessions**. Frontend mocks `docs/API.md`; don't wait
  for real endpoints.
- If code and `.agent/PLAN.md` disagree, fix both in the same commit. The docs are the source of truth
  for *intent*.
