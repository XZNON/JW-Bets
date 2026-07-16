# JW Bets — Design

Written by F1. **F2–F6 follow this rather than re-deciding it.** If you're about to make a visual
choice that isn't in here, the answer is probably already implied by "the signature" below — start
there.

Read [.agent/IDEA.md](../.agent/IDEA.md) for *why the product is like this*. This file is only about
how it looks, and why.

**Everything already built is rendered at [`/kitchen-sink`](../app/kitchen-sink/page.tsx), in every
state.** Open it before you build anything. If a component nearly fits, extend it; don't write a
second one. If you add a shared component, add it to the kitchen sink in all its states — that's the
deal that keeps the next session from rebuilding your work.

---

## The direction: slate and chalk

**The app is the slate behind the bar, not a sportsbook.**

The brief's real tension is *ledger/notebook* vs. *live-odds-board*, and the product's single job is
**"is this number real yet?"**. Both resolve into one idea, and it's an artifact from the brief's own
world rather than a metaphor bolted on: **a bar tab is chalked up, and inked when it's settled.**

That maps onto pari-mutuel exactly. Odds while a bet is `OPEN` are a function of the pool, not a
promise — they move every time anyone else bets. They're chalk. At `LOCKED`, after reconciliation,
they're computed from money actually in the pot, stored, and never recomputed. That's ink.

### Why dark

Not for the reason betting apps are dark. Three reasons, in order:

1. It's used one-handed, in a pub, at night, in the 30 seconds before a match starts.
2. **The signature needs it.** Chalk-vs-ink is a real material difference on a dark ground. On white,
   "provisional" would just be grey text — which is what every disabled state everywhere looks like,
   and it would read as *broken* rather than *soft*.
3. A slate has one side. **There is no light theme**, deliberately — one less thing for five sessions
   to keep in sync.

The board is warm dark grey-green (`#171B1C`), not `#0A0A0A`, and the accent is muted brass, not
acid. That's the deliberate distance from the near-black + one-bright-accent house style that every
real betting app already uses.

---

## The signature: the dashed rule

**Anything not yet true is chalk with a dashed edge. Anything true is struck solid.**

One rule, generalised across numbers, odds, badges and panels. It's the whole system. It means a
later session never has to ask how to render a new provisional thing.

Note the hierarchy, and keep it: **"true" is the plain default; provisional is the *marked* state.**
The app treats truth as normal and softness as annotated, never the reverse.

Provisional carries **three redundant cues**, because at 390px, at night, slightly drunk, one is not
enough:

| Cue | What it is |
| --- | --- |
| `~` prefix | universal "approximately", costs one glyph |
| chalk grey | never bone, never brass |
| dashed rule | the `.rule-dashed` underline, hugging the glyphs |

Plus a faint `chalk-dust` text-shadow — a provisional number is very slightly out of focus, the way
chalk never has a hard edge. It reads as soft before you consciously register why.

Final carries **none** of these. Just bone or brass, sharp, no decoration.

> **This is not a style choice.** API.md: "A client that renders provisional odds as if they were
> final is a bug." IDEA.md is blunter: "if you put a number next to someone's money they will take it
> seriously no matter what you intended." Never render a provisional figure without going through
> `<Money>` / `<Odds>` / `<Figure>` with `provisional` set.

### The lock reveal

`<Odds>` defaults to brass and goes chalk → brass the moment `provisional` flips false. That
transition is the payoff for the entire reconciliation phase (IDEA.md: "that reveal should feel like
the real one"). **F3 owns making it land** — the components hand you the two states; the animation
between them is yours. Respect `prefers-reduced-motion` (globals.css already kills durations).

**Resolved by F3.** `<Odds>`'s brass default and "one or two brass figures per screen, maximum"
above collide head-on the moment a bet has more than two outcomes: a LOCKED four-outcome bet would
put brass on every row, and the palette's own rule says that's the same as putting brass nowhere.

F3 kept the discipline rule and overrode the component default on the outcome table specifically:

- **Final odds in the outcome table render bone** — true, sharp, no decoration. Bone already reads as
  "settled" against chalk; it doesn't need brass to say so a second time.
- **Brass stays reserved for the ≤2 figures that are about *your* money**: your projected return
  (`myProjectedReturnPaise`, the one `size="xl"` hero figure on the screen), and the odds on the
  outcome you actually backed — or the winning outcome, once `RESOLVED`. `<OutcomeRow highlight>`
  is the switch: `false` renders bone, `true` renders brass.
- A bet you're not in has **zero brass on screen**. That's correct, not a bug — nothing on that
  screen is your number.

The lock reveal still lands doing this: the whole table goes chalk → bone in one sweep, and your row
(if you have one) goes chalk → brass in the same sweep. It arguably reads *harder* this way — your
number visibly separates from the board's numbers at the exact moment they both go final.

---

## Palette

Each colour has exactly **one job**. Sticking to that is what keeps the board quiet.

| Token | Hex | Job |
| --- | --- | --- |
| `board` | `#171B1C` | The slate. The page. |
| `panel` | `#1F2426` | A card lifted off it. |
| `panel-high` | `#262D30` | Popovers, inputs. |
| `rule` | `#2C3235` | Borders, dividers. |
| `rule-strong` | `#3D4548` | Borders that need to be seen. |
| `chalk` | `#9AA5A8` | Provisional. Also the general muted tone. |
| `chalk-dim` | `#838F92` | Labels, captions, absolute timestamps. |
| `bone` | `#F1EDE3` | Primary text. A number written properly. |
| `brass` | `#BE9A5C` | **THE number:** final odds, your payout. |
| `sindoor` | `#E8605A` | Outstanding, disputed, void. The red dot. |
| `moss` | `#7A9161` | Confirmed, settled, paid. |
| `ember` | `#D97B3C` | Held — waiting on a person, routinely. |

Use them as Tailwind utilities: `bg-board`, `text-chalk`, `border-rule`. shadcn's tokens are already
pointed at these in `globals.css`, so its primitives inherit the board for free — **retheme there,
never restyle a shadcn component one-off.**

**Brass is the discipline test.** It never touches a button, a border for its own sake, or a
decoration — only a number that is actually true. One or two brass figures per screen, maximum. If
everything is brass, nothing is.

**Why these values, specifically:**

- Every semantic tone clears **WCAG AA (4.5:1) for small text on both `board` and `panel`** —
  measured, not eyeballed. That's why `sindoor` and `ember` sit lighter than their names suggest: a
  deep vermilion is gorgeous and unreadable at 11px on this board, and the figures it carries ("you
  owe ₹2,000", a P&L in the red) are exactly the ones people must read. Don't darken them back.
- They're separated by **hue**, not just lightness — brass 38°, ember 24°, sindoor 3°. "Routine,
  waiting on someone" and "frozen, disputed" must never be confused at a glance.
- `chalk-dim` is the floor. Nothing dimmer than it carries text.

---

## Type — the board shouts, the voice explains, the ledger records

| Role | Face | Where |
| --- | --- | --- |
| `font-display` | **Big Shoulders** (600/700) | Bet titles, room names, screen headings. |
| `font-sans` | **Instrument Sans** | Everything you read as a sentence: body, labels, buttons, criteria. |
| `font-mono` | **IBM Plex Mono** | **Every number, amount and timestamp.** |

- **Display is condensed signage** — the odds-board half of the tension. It also fits "Will Dave text
  his ex before Christmas?" at 390px, which a wide face won't. Use it with restraint: titles and
  headings, never body.
- **Body is a warm neutral grotesk that isn't Inter or Geist**, so it reads as a voice rather than a
  default.
- **Mono for money is a rule, not a preference.** Tabular figures (wired on in `globals.css`) buy
  column alignment for free on F3's outcome table and F5's 20-row reconcile screen, and they make
  every figure in the app visually one system. `<Figure>` applies it — you shouldn't be hand-setting
  `font-mono` on a number.

Sizes live in `<Figure size>`: `xs` `sm` `md` `lg` `xl`. **`xl` is the hero figure — one per screen.**

Google renamed *Big Shoulders Display* → `Big_Shoulders`. Same face; that's the import name in
`app/layout.tsx`.

---

## Spacing, shape, layout

Tailwind's 4px scale, used at a deliberately small number of steps. Don't invent intermediate values.

| Step | Use |
| --- | --- |
| `gap-1` / `gap-1.5` | inside a label + figure stack |
| `gap-3` | between sibling cards; grid gaps |
| `p-3` | list row padding |
| `p-4` | panel padding |
| `gap-10` | between sections |
| `px-4` | **page gutter. Never less** — thumbs need it. |
| `h-14` | the header |
| `max-w-3xl` | the content column, centred |

**Radius is small on purpose:** `--radius: 0.5rem`; `rounded-sm` for badges and tags, `rounded-md`
for panels. A ledger has square-ish ruled boxes, not pill-shaped cards. Not zero either — zero
radius plus hairline rules is the broadsheet look, and this isn't a newspaper.

**Phone-first, always.** Design at 390px and scale up. The page must never scroll horizontally; wide
content scrolls inside its own `overflow-x-auto` container.

---

## What exists — use it, don't rebuild it

All at [`/kitchen-sink`](../app/kitchen-sink/page.tsx).

| Component | Notes |
| --- | --- |
| `<Money paise>` | **Every rupee figure in the app.** No exceptions. |
| `<Odds value>` | Decimal odds. Display-only — it never does arithmetic. |
| `<Figure>` | The base both are built on. Use for a number they don't cover (counts, percentages) so it still obeys the rules. |
| `<ProvisionalTag>` / `<ProvisionalNote>` | The "tagged" half of "greyed, tagged, obviously soft". |
| `<Countdown to serverTime>` | Live, relative **and** absolute. All four of a bet's timestamps. |
| `<StatusBadge status>` | Every `BetStatus`. |
| `BET_STATUS_COPY` | The label + one-line meaning per status. **Use these words** — a status that reads "Reconciling" on one screen and "Closed" on the next is two states to a user. |
| `<AppShell>` | Wordmark, room switcher, auth state. Takes plain props; hand it real session data from a server component. `signInAction={false}` drops the header's sign-in link, for the sign-in screen itself. |

Added by F2:

| Component | Notes |
| --- | --- |
| `<EmptyState>` | Title, one-sentence body, up to two actions. Dashed box — an empty board is the emptiest provisional thing there is. |
| `<ErrorState>` | Renders the API's **own `message`** (it's human-readable and safe to show). Omit `onRetry` where a retry can't help — `FORBIDDEN` won't fix itself on a second tap. |
| `<Skeleton>` / `<SkeletonRows>` | Chalk on the slate, not a spinner. `SkeletonRows` carries the `aria-busy` + one live "Loading…" so a reader hears it once, not per row. |
| `<CopyButton value>` | Copy with proof it worked, and a real failure path (the clipboard API is absent on an insecure origin). **F4: this is your tap-to-copy UPI ID.** |
| `<RoleBadge role>` | Admin only; `MEMBER` renders nothing. Not brass — admin is a job, not a rank. |
| `<Input>` | shadcn's, themed. `h-11` and `text-base` — under 16px iOS zooms on focus, which is a horizontal scroll. |
| `<Button size="touch">` | 44px. shadcn's scale tops out at `h-9`, which is a desktop toolbar's number, not a thumb's. |
| `useAsync(fn, key)` | `hooks/use-async.ts`. One read → `loading | ready | error` + `retry`, so the three states are the same shape on every screen. `error` is always an `ApiError`, so you can branch on `.code`. |

Added by F3:

| Component | Notes |
| --- | --- |
| `<BetTimeline>` | The four timestamps (five during `CLOSED`) as a rail. One live, ticking mark; the rest are plain dates — solid bone once passed, dashed chalk while still ahead. |
| `<StatusBoard status>` | The one-line strip under a bet's title: what the status means, tinted, plus a caller-supplied `secondary` for what it means for *you*. `VOID` shows the real `voidReason`, struck through, instead of the generic copy. |
| `<OutcomeRow>` / `<PositionRow>` / `<RedDot>` | The outcome table row (a `<details>` disclosure of who's in it) and the position line inside it. `highlight` is the brass switch — see "Resolved by F3" above. |
| `useLockReveal(betId, status)` / `revealRowProps(i, revealing)` | `components/lock-reveal.tsx`. Fires on a live CLOSED→LOCKED transition or on first view of an already-LOCKED bet this session (`sessionStorage`-gated). Spread `revealRowProps` onto each row; the CSS lives in `globals.css` as `.lock-reveal-row`. |

### Where the data comes from (until I1)

F2 built the mock seam the frontend track runs on:

- **`types/api.ts`** — hand-written mirrors of `docs/API.md`. The JSON in that file is the source, not
  the Prisma model. F3–F6 extend it with the bet-detail, contribution and payout shapes.
- **`mocks/api.ts`** — one function per endpoint, returning API.md's exact JSON and rejecting with an
  `ApiError` carrying the contract's `code`. **I1 replaces each body with a `fetch` and keeps every
  signature.** Screens import from here and nowhere else.
- **`?mock=loading|empty|error`** on any screen forces that state in a browser, with no database. Use
  it when you build a screen's non-happy states — a state you can only reach by commenting out a line
  is a state nobody reviews.

### `<Money>` — the rules

```tsx
<Money paise="4500000" />                       // ₹45,000
<Money paise={100n} />                          // ₹1
<Money paise="1234567800" />                    // ₹1,23,45,678  ← Indian grouping
<Money paise="640000" provisional />            // ~₹6,400, chalk, dashed
<Money paise="633000" tone="brass" />           // the payout figure
<Money paise="-380000" signed tone="sindoor" /> // -₹3,800
```

`paise` is `bigint | string` and **never `number` — passing one is a compile error.** That union is
load-bearing: PLAN.md invariant 1 is "no float touches a rupee value, ever", and API.md ships money
as decimal strings precisely so a careless `a + b` fails loudly. Parse with `BigInt()` at the edge,
never `Number()` or `parseInt()`. Formatting (including Indian grouping) is
[`lib/money.ts`](../lib/money.ts)'s job — `<Money>` is only the visual half.

### Status: dashed vs solid

| Solid — these figures can't change | Dashed — they still can |
| --- | --- |
| `LOCKED` `SETTLED` `VOID` | `DRAFT` `OPEN` `CLOSED` `RESOLVED` `DISPUTED` |

`RESOLVED` is dashed despite a winner existing, because it's provisional until the dispute window
shuts. The rule already knew that — which is how you can tell it's the right rule.

`CLOSED` is labelled **"Reconciling"**: the stored status is a system word, but what a person needs
to know is that someone's checking who actually paid. Ember, not red — it's the routine path, and a
status that cries wolf on every bet stops being read.

### `<Countdown>` — read this before using it

It ticks off the response's **`serverTime`** with the device's clock skew corrected out. The device
clock is "wrong, in another timezone, or being cheated with" (API.md).

**It is not authoritative.** PLAN.md invariant 4: server time decides whether a bet is late, and the
server rejects late money regardless of what this displayed. The captured offset includes network
latency, so it reads very slightly generous. **Never gate a mutation on it** — F4 handles the
resulting `BET_CLOSED` error properly instead.

Times render in IST, formatted by hand rather than via `Intl`. Same call `lib/money.ts` makes ("so it
can't drift with the host's ICU data"), and it means server and client can't disagree — no hydration
mismatch to suppress. India is UTC+5:30 with no DST, so the whole timezone problem is one constant.

---

## One toolchain trap — write `’`, never `&rsquo;`

**A JSX text node containing an HTML entity loses its leading space.** Found in F2, verified against
the DOM, not a theory:

```jsx
the <Code>X</Code> word, entity here&rsquo;s one.   →  "the Xword, entity here’s one"   ✗
the <Code>X</Code> word, literal ’ apostrophe.     →  "the X word, literal ’ apostrophe" ✓
```

It's an SWC/Turbopack quirk and it is silent — it costs a *space*, so it survives review and shows up
as `dave@example.comis on the books` on a real screen. It bites this app hard because the voice is
full of apostrophes.

So: **type the character** (`’ ‘ “ ” — …`). ESLint's `react/no-unescaped-entities` only bans literal
`'` `"` `>` `}`, so the typographic ones are legal and were never the reason to reach for an entity.

## The quality floor

Not negotiable, and not worth announcing in the UI:

- **390px first.** No horizontal scroll on the page, ever.
- **Contrast**: any new colour clears 4.5:1 on `board` *and* `panel` before it ships.
- **Focus is visible** — a brass ring, wired globally in `globals.css`. Don't remove it.
- **`prefers-reduced-motion` is respected** globally. Motion is for the lock reveal and the `OPEN`
  live dot; it is not ambient.
- **Empty and error states are designed, not a spinner and a shrug.** An error says what happened and
  what to do; it doesn't apologise and it's never vague.

## Voice

Mates giving each other stick, not a sportsbook. Plain verbs, sentence case, no filler, no selling —
nobody here needs persuading and there is no landing page.

An action keeps its name through the whole flow: the button that says "Confirm paid" produces a row
that reads "Paid". Say what happened in the user's terms, not the system's — "Waiting on the creator
to check who actually paid", not "Contribution status: PENDING".

Be honest about money, always. The preview is an estimate and says so. "I've sent it" is a claim, not
proof. Void means everyone's made whole.
