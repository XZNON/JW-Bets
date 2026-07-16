# JW Bets — The Idea

A private pari-mutuel betting ledger for the JW group (~15–20 people). Sports and stupid bets alike.

**The site never touches money.** It tracks. People pay each other over UPI. Every rupee figure in this
app is a record of something that happened outside it.

---

## The one-paragraph version

Someone in the group creates a bet with two or more outcomes ("Who wins the league?", "Will Dave text
his ex before Christmas?"). They set when it opens, when it closes, and what counts as the answer.
Everyone else picks an outcome and puts money in — paying the bet's creator directly over UPI. When the
pool closes, the creator reconciles who actually paid; anyone who didn't is voided out. Then the odds
are final. The event happens, the creator resolves it, and after a dispute window they pay the winners.
Winners confirm they got their money. Every step is visible to everyone in the room.

---

## Decisions, and why

Each of these was argued through. Don't reverse one without understanding what it was trading against.

### Pari-mutuel, not fixed-odds

Everyone bets into a pool. Winners split the pool in proportion to their stake. Nobody is the house,
nobody carries risk, and no one has to front money.

The consequence: **odds are a function of the pool, not a promise.** A bet placed at "3.0" does not pay
3.0 — it pays whatever the final pool ratio turns out to be, including the effect of that bet itself.

### Top-ups merge into one position

Bet ₹5,000 on Arsenal, later add ₹2,000, and you have a single ₹7,000 position. There is no per-stake
odds tracking because there are no locked odds — everything pays at final pool odds.

**Known cost:** this means there is zero reward for betting early. Late money gets identical odds to
early money, so the optimal play is to bet at the last second with full information. Real pari-mutuel
lives with this. Expect a rush at the buzzer; consider closing pools earlier than feels natural.

### Fully open — odds, amounts, and who bet what

Hiding individual stakes was considered and dropped. It was never really possible anyway: **odds *are*
the pool split**, so showing odds while hiding totals is arithmetically incoherent. And in a 20-person
group, aggregates leak individual positions regardless.

Blind/sealed betting was designed in detail and then dropped. Recorded here because the reasoning
matters if anyone wants to revisit it:

- It fixed late sniping and probing completely.
- But it broke pari-mutuel's self-correction. Lopsided pools normally fix themselves — everyone's on
  Arsenal, Chelsea drifts to 6.0, money comes across. Sealed, nobody can see the imbalance, so nobody
  corrects it. You get pools where 18 of 20 picked the same side and winners get back roughly what they
  put in.
- It made "nobody backed the winner" a routine event rather than an edge case.
- It collided head-on with top-ups: bet ₹1, see the odds, then top up ₹20,000 with full information
  while everyone else is still in the dark. A one-rupee probe buys sight.

Open betting is also less code and less explaining. The cost we accepted is sniping.

### Live odds are indicative only

Live odds are decorative. They must be **visibly labelled provisional** — greyed, tagged, obviously
soft — because if you put a number next to someone's money they will take it seriously no matter what
you intended.

The real odds appear at **pool lock**, after reconciliation, and that reveal should feel like the
real one.

### Money: per-bet escrow to the creator

Each bet carries its creator's UPI ID and QR code. Bettors pay the creator before close. The creator
pays winners at resolution.

This replaced a rolling-balance/settle-up design. Rolling was frictionless but carried default risk —
you could lose and vanish. Escrow secures the money before the event.

**What escrow cost us**, and it is worth remembering:

- The creator wears five hats: sets the terms, bets in their own pool, holds every rupee, judges the
  outcome, pays out. That is a lot of trust in one person who has money on the result.
- The site has **no power to make a creator pay out**. If they sit on ₹40,000, the app can only record
  that it happened. Enforcement is social. This is why history and reputation matter.
- ~20 manual payment confirmations per bet, forever. This is the ongoing cost and the most likely thing
  to quietly kill the app. Watch it.

### Payment before close, unpaid bets void

Pool odds are computed from money actually in the pot. A pledge that never arrives makes everyone's
payout wrong. So money must land before the pool is real.

This forced a **third lifecycle phase**. Not "betting closes → done", but:

> betting closes → payment/confirmation window → pool locks, odds final

Bets close at midnight, the creator has until (say) 10am to reconcile, unpaid contributions void, and
*then* the odds are true. We lose the clean dramatic lock at midnight and get a pool that's actually
real.

Confirmation is manual: the creator eyeballs their UPI notifications and toggles people paid. The site
tracks who's outstanding so nobody has to nag in the group chat — the red dot does the chasing.

### Disputes

Resolution is **provisional**. Anyone in the pool can flag it during a dispute window; a flag freezes
the payout and escalates to the group admin.

This exists because creator-resolves-their-own-bet is otherwise a trust exercise, not a betting site.
It'll be fine nineteen times and then blow up once, on the vaguest criteria, in the bet where it
matters most. Nobody should ever be sole judge of money they are personally holding.

Void-and-refund is a get-out-of-jail card for a creator who dislikes where the pool landed, so it is
disputable on the same terms.

### Rake: exists, off by default

Per-bet toggle, default off.

Rake is also the thing that most changes legal exposure. Friends settling a private pool between
themselves is a very different animal from an operator taking a cut — in India and most everywhere
else. Think hard before switching it on.

### N-outcome, not binary

A bet has 2+ named outcomes. Binary is just the 2-outcome case. Costs a little on every screen; means
"who wins the league" never has to be faked as several separate bets.

### Rooms

Rooms are real containers — "Euros 2028", "Random", "Office". Bets live inside a room, leaderboards are
per-room. Magic-link auth, no passwords, one tap from WhatsApp on a phone.

Persistent identity is what makes history, leaderboards, and creator reputation possible at all.

---

## Deliberately not built

- **No payment processing.** Not now, not later. UPI is peer-to-peer between friends; the site records.
- **No rolling balance / settle-up graph.** Escrow made each bet financially self-contained. All the
  Splitwise-style minimal-transfer machinery is gone.
- **No odds locking.** It would reintroduce a house.
- **No enforcement.** The site's only power is memory and visibility.

---

## Open questions

Not blocking, but undecided:

- **Creator reputation.** Visible history — "settled 14/14 bets, avg payout 2 days" — so reputation does
  the enforcing the app can't. Probably worth it.
- **Hedging.** Can one person back two outcomes in the same bet? The schema allows it. Never discussed
  whether the UI should.
- **Postponed events.** Reopen exists, but the exact rule for a match postponed *after* pool lock isn't
  written down.
- **Who settles a dispute on the admin's own bet?** A creator is frozen out of adjudicating their own
  dispute even when they're the room admin — nobody is sole judge of money they're holding. So a
  dispute on the sole admin's bet has nobody to settle it. Needs a second admin, or another route.
  See PLAN.md "Lifecycle".
