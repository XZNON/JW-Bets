import { AppShell } from "@/components/app-shell";
import { BetTimeline } from "@/components/bet-timeline";
import { CopyButton } from "@/components/copy-button";
import { Countdown } from "@/components/countdown";
import { CreatorRep } from "@/components/creator-rep";
import { DisputePanel } from "@/components/dispute-panel";
import { CalloutCard, LeaderRow, PodiumCard } from "@/components/leaderboard";
import { Money } from "@/components/money";
import { Odds } from "@/components/odds";
import { OutcomeRow } from "@/components/outcome-row";
import { PositionRow } from "@/components/position-row";
import { Figure, ProvisionalNote, ProvisionalTag } from "@/components/provisional";
import { RoleBadge } from "@/components/role-badge";
import { EmptyState, ErrorState, Skeleton, SkeletonRows } from "@/components/states";
import { StatusBoard } from "@/components/status-board";
import { BET_STATUS_COPY, StatusBadge, type BetStatus } from "@/components/status-badge";
import { disputeConsequences } from "@/lib/dispute-consequences";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import type { Dispute, LeaderboardRow, Outcome } from "@/types/api";
import { LockRevealDemo } from "./lock-reveal-demo";
import { LockSummaryDemo } from "./lock-summary-demo";

/**
 * Every component, every state. This route exists so F2–F6 can see what already
 * exists instead of quietly rebuilding it. If you add a shared component, add it
 * here in all its states — that's the deal.
 *
 * Dynamic because the countdowns are anchored to a real server clock, which is the
 * pattern the whole app uses. Freezing it at build time would demo a lie.
 */
export const dynamic = "force-dynamic";

const HOUR = 60 * 60 * 1000;

const ROOMS = [
  { slug: "euros-2028", name: "Euros 2028" },
  { slug: "random", name: "Random" },
  { slug: "office", name: "Office" },
];

const STATUSES: BetStatus[] = [
  "DRAFT",
  "OPEN",
  "CLOSED",
  "LOCKED",
  "RESOLVED",
  "DISPUTED",
  "SETTLED",
  "VOID",
];

const DEMO_OUTCOMES: Outcome[] = [
  {
    id: "demo-out-arsenal",
    label: "Arsenal",
    sortOrder: 0,
    poolPaise: "1500000",
    bettorCount: 4,
    odds: "2.35",
    isWinner: false,
    positions: [
      {
        id: "demo-pos-dave",
        user: { id: "demo-dave", name: "Dave", image: null },
        outcomeId: "demo-out-arsenal",
        totalPaise: "700000",
        confirmedPaise: "500000",
        outstandingPaise: "200000",
        contributions: [],
      },
      {
        id: "demo-pos-sam",
        user: { id: "demo-sam", name: "Sam", image: null },
        outcomeId: "demo-out-arsenal",
        totalPaise: "300000",
        confirmedPaise: "300000",
        outstandingPaise: "0",
        contributions: [],
      },
      {
        id: "demo-pos-rohit",
        user: { id: "demo-rohit", name: "Rohit Balasubramanian", image: null },
        outcomeId: "demo-out-arsenal",
        totalPaise: "500000",
        confirmedPaise: "500000",
        outstandingPaise: "0",
        contributions: [],
      },
    ],
  },
  {
    id: "demo-out-chelsea",
    label: "Chelsea — the winner",
    sortOrder: 1,
    poolPaise: "900000",
    bettorCount: 2,
    odds: "1.85",
    isWinner: true,
    positions: [
      {
        id: "demo-pos-priya",
        user: { id: "demo-priya", name: "Priya", image: null },
        outcomeId: "demo-out-chelsea",
        totalPaise: "600000",
        confirmedPaise: "600000",
        outstandingPaise: "0",
        contributions: [],
      },
      {
        id: "demo-pos-meera",
        user: { id: "demo-meera", name: "Meera", image: null },
        outcomeId: "demo-out-chelsea",
        totalPaise: "300000",
        confirmedPaise: "300000",
        outstandingPaise: "0",
        contributions: [],
      },
    ],
  },
  {
    id: "demo-out-spurs",
    label: "Spurs",
    sortOrder: 2,
    poolPaise: "0",
    bettorCount: 0,
    odds: null,
    isWinner: false,
    positions: [],
  },
];

const PALETTE = [
  { name: "board", hex: "#171B1C", job: "The slate. The page." },
  { name: "panel", hex: "#1F2426", job: "A card lifted off it." },
  { name: "panel-high", hex: "#262D30", job: "Popovers, inputs." },
  { name: "rule", hex: "#2C3235", job: "Borders, dividers." },
  { name: "rule-strong", hex: "#3D4548", job: "Borders that need to be seen." },
  { name: "chalk", hex: "#9AA5A8", job: "Provisional. Anything not true yet." },
  { name: "chalk-dim", hex: "#838F92", job: "Labels, captions, the quiet stuff." },
  { name: "bone", hex: "#F1EDE3", job: "Primary text. A number written properly." },
  { name: "brass", hex: "#BE9A5C", job: "THE number: final odds, your payout." },
  { name: "sindoor", hex: "#E8605A", job: "Outstanding, disputed, void." },
  { name: "moss", hex: "#7A9161", job: "Confirmed, settled, paid." },
  { name: "ember", hex: "#D97B3C", job: "Held — waiting on a person." },
];

/* -------------------------------------------------------------------------- */
/* F6 demo data — disputes and leaderboard.                                     */
/* -------------------------------------------------------------------------- */

const ref = Date.now();
const iso = (offsetMs: number) => new Date(ref + offsetMs).toISOString();
const demoUser = (id: string, name: string) => ({ id, name, image: null });

const DEMO_DISPUTE_RESOLVED: Dispute = {
  id: "ks-d-res",
  betId: "ks-bet",
  raisedBy: demoUser("ks-priya", "Priya"),
  reason:
    "The timing mat glitched at 30k and Arjun’s splits don’t reconcile — his watch has him at 4:03. Asking for the watch time to stand.",
  status: "OPEN",
  raisedAgainst: "RESOLVED",
  resolutionNote: null,
  createdAt: iso(-6 * HOUR),
  resolvedAt: null,
  resolvedBy: null,
};

const DEMO_DISPUTE_VOID: Dispute = {
  id: "ks-d-void",
  betId: "ks-bet",
  raisedBy: demoUser("ks-arjun", "Arjun"),
  reason: "We finished the game 3-a-side and the Blues won 6–4. Meera only called it off once she was losing.",
  status: "OPEN",
  raisedAgainst: "VOID",
  resolutionNote: null,
  createdAt: iso(-3 * HOUR),
  resolvedAt: null,
  resolvedBy: null,
};

const DEMO_DISPUTE_UPHELD: Dispute = {
  id: "ks-d-up",
  betId: "ks-bet",
  raisedBy: demoUser("ks-priya", "Priya"),
  reason: "Match abandoned at half time; the criteria say a 90-minute result.",
  status: "UPHELD",
  raisedAgainst: "RESOLVED",
  resolutionNote: "Abandoned game, the criteria are explicit about a full 90. Voided and refunded.",
  createdAt: iso(-2 * 24 * HOUR),
  resolvedAt: iso(-1 * 24 * HOUR),
  resolvedBy: demoUser("ks-sam", "Sam"),
};

const DEMO_DISPUTE_REJECTED: Dispute = {
  id: "ks-d-rej",
  betId: "ks-bet",
  raisedBy: demoUser("ks-priya", "Priya"),
  reason: "Villa kept a clean sheet in the late game the stats page hadn’t posted yet — asking for a recount.",
  status: "REJECTED",
  raisedAgainst: "RESOLVED",
  resolutionNote: "Checked the page once the late game posted — Arsenal still top the clean sheets. The call stands.",
  createdAt: iso(-2 * 24 * HOUR),
  resolvedAt: iso(-1 * 24 * HOUR),
  resolvedBy: demoUser("ks-sam", "Sam"),
};

const LB_PODIUM: LeaderboardRow = {
  rank: 1,
  user: demoUser("ks-sam", "Sam"),
  netPaise: "1240000",
  stakedPaise: "5000000",
  returnedPaise: "6240000",
  betsPlaced: 14,
  betsWon: 9,
  winRatePct: "64.3",
  biggestWinPaise: "800000",
  biggestWin: { betId: "ks-bet", title: "Dave texts his ex by Christmas" },
  worstCallPaise: "-450000",
  worstCall: { betId: "ks-bet", title: "Who wins the league?" },
};

const LB_UP: LeaderboardRow = {
  rank: 2,
  user: demoUser("ks-rohit", "Rohit Balasubramanian"),
  netPaise: "600000",
  stakedPaise: "4000000",
  returnedPaise: "4600000",
  betsPlaced: 11,
  betsWon: 6,
  winRatePct: "54.5",
  biggestWinPaise: "700000",
  biggestWin: { betId: "ks-bet", title: "Marathon under 4h" },
  worstCallPaise: "-300000",
  worstCall: { betId: "ks-bet", title: "Rain on Sunday" },
};

const LB_YOU: LeaderboardRow = {
  rank: 3,
  user: demoUser("ks-dave", "Dave"),
  netPaise: "150000",
  stakedPaise: "3000000",
  returnedPaise: "3150000",
  betsPlaced: 14,
  betsWon: 7,
  winRatePct: "50.0",
  biggestWinPaise: "500000",
  biggestWin: { betId: "ks-bet", title: "Clean sheets" },
  worstCallPaise: "-400000",
  worstCall: { betId: "ks-bet", title: "Top scorer" },
};

const LB_DOWN: LeaderboardRow = {
  rank: 6,
  user: demoUser("ks-arjun", "Arjun"),
  netPaise: "-3300000",
  stakedPaise: "4500000",
  returnedPaise: "1200000",
  betsPlaced: 12,
  betsWon: 2,
  winRatePct: "16.7",
  biggestWinPaise: "200000",
  biggestWin: { betId: "ks-bet", title: "Dave texts his ex" },
  worstCallPaise: "-1500000",
  worstCall: { betId: "ks-bet", title: "Marathon under 4h" },
};

/**
 * Stands in for the `serverTime` every bet-carrying API response includes. Behind an
 * async boundary because reading a clock during render isn't pure — and because this
 * is the shape F2–F6 will really have: server time arrives with the data, not from
 * the device.
 */
async function getServerClock() {
  const now = Date.now();
  return { now, serverTime: new Date(now).toISOString() };
}

export default async function KitchenSink() {
  const { now, serverTime } = await getServerClock();

  return (
    <AppShell rooms={ROOMS} currentRoomSlug="euros-2028" user={{ name: "Dave" }}>
      <div className="flex flex-col gap-10 pb-16">
        <header className="flex flex-col gap-2">
          <h1 className="font-display text-4xl font-bold leading-none tracking-wide text-bone">
            Kitchen sink
          </h1>
          <p className="max-w-prose font-sans text-sm leading-relaxed text-chalk">
            Every shared component, in every state. Build from these — if something here nearly fits,
            extend it rather than writing a second one. The direction and the reasoning behind it are
            in <Code>docs/DESIGN.md</Code>.
          </p>
        </header>

        {/* ------------------------------------------------------------------ */}
        <Section
          title="The signature"
          note="A bar tab is chalked up, then inked when it's settled. Chalk means the number can still change. That's the whole system — it applies to money, odds, badges and panels alike."
        >
          <div className="grid grid-cols-2 gap-3">
            <Panel>
              <Eyebrow>While open</Eyebrow>
              <Odds value="2.35" provisional size="xl" />
              <Money paise="640000" provisional size="sm" />
              <ProvisionalTag className="mt-1 self-start" />
            </Panel>
            <Panel>
              <Eyebrow>After lock</Eyebrow>
              <Odds value="2.11" size="xl" />
              <Money paise="633000" tone="brass" size="sm" />
              <span className="mt-1 self-start font-sans text-[10px] font-medium uppercase tracking-[0.09em] text-brass">
                Final
              </span>
            </Panel>
          </div>
          <ProvisionalNote className="mt-1" />
          <p className="font-sans text-xs leading-relaxed text-chalk-dim">
            Three cues, deliberately redundant: the <Code>~</Code> prefix, chalk grey, and the dashed
            rule. At 390px, in a pub, at night, one cue is not enough.
          </p>
        </Section>

        {/* ------------------------------------------------------------------ */}
        <Section
          title="Money"
          note="Every rupee figure in the app goes through <Money>. It takes bigint | string paise — a number won't compile."
        >
          <Rows>
            <Row label="₹1">
              <Money paise={100n} />
            </Row>
            <Row label="₹1,00,000 — Indian grouping">
              <Money paise="10000000" />
            </Row>
            <Row label="₹1,23,45,678 — grouping at scale">
              <Money paise="1234567800" />
            </Row>
            <Row label="Paise shown when non-zero">
              <Money paise="50050" />
            </Row>
            <Row label='decimals="always" — for columns'>
              <Money paise="50000" decimals="always" />
            </Row>
            <Row label="symbol={false}">
              <Money paise="10000000" symbol={false} />
            </Row>
            <Row label="signed — P&L, up">
              <Money paise="1250000" signed tone="moss" />
            </Row>
            <Row label="signed — P&L, down">
              <Money paise="-380000" signed tone="sindoor" />
            </Row>
            <Row label="provisional — a projected return">
              <Money paise="640000" provisional />
            </Row>
            <Row label='tone="brass" — the payout figure'>
              <Money paise="633000" tone="brass" />
            </Row>
          </Rows>

          <div className="flex flex-wrap items-baseline gap-4 rounded-md border border-rule bg-panel p-4">
            <Money paise="4500000" size="xl" tone="brass" />
            <Money paise="4500000" size="lg" />
            <Money paise="4500000" size="md" />
            <Money paise="4500000" size="sm" />
            <Money paise="4500000" size="xs" />
          </div>
        </Section>

        {/* ------------------------------------------------------------------ */}
        <Section
          title="Odds"
          note="Display-only strings — this component never does arithmetic. Default tone is brass, so the lock reveal is just `provisional` flipping false."
        >
          <Rows>
            <Row label="Provisional — while OPEN">
              <Odds value="2.35" provisional />
            </Row>
            <Row label="Final — at LOCKED and after">
              <Odds value="2.11" />
            </Row>
            <Row label="null — nobody's backed it">
              <Odds value={null} />
            </Row>
            <Row label="Long odds, provisional">
              <Odds value="14.80" provisional />
            </Row>
            <Row label="Odds-on favourite, final">
              <Odds value="1.06" />
            </Row>
          </Rows>

          <div className="grid grid-cols-2 gap-3">
            <Panel>
              <Eyebrow>Provisional, big</Eyebrow>
              <Odds value="3.40" provisional size="xl" />
            </Panel>
            <Panel>
              <Eyebrow>Final, big</Eyebrow>
              <Odds value="3.40" size="xl" />
            </Panel>
          </div>
        </Section>

        {/* ------------------------------------------------------------------ */}
        <Section
          title="Status"
          note="Dashed = the figures on this screen can still change. Solid = they can't. LOCKED, SETTLED and VOID are the only solid ones."
        >
          <ul className="flex flex-col divide-y divide-rule rounded-md border border-rule bg-panel">
            {STATUSES.map((status) => (
              <li key={status} className="flex items-start gap-3 p-3">
                <span className="w-28 shrink-0">
                  <StatusBadge status={status} />
                </span>
                <span className="flex min-w-0 flex-col gap-0.5">
                  <code className="font-mono text-[10px] uppercase tracking-wider text-chalk-dim">
                    {status}
                  </code>
                  <span className="font-sans text-xs leading-relaxed text-chalk">
                    {BET_STATUS_COPY[status].meaning}
                  </span>
                </span>
              </li>
            ))}
          </ul>

          <div className="flex flex-wrap gap-2">
            {STATUSES.map((status) => (
              <StatusBadge key={status} status={status} size="sm" />
            ))}
          </div>
        </Section>

        {/* ------------------------------------------------------------------ */}
        <Section
          title="Countdown"
          note="Ticks off serverTime with the device skew corrected out — never the device clock. Shows relative and absolute together, always. It is not authoritative: the server rejects late money regardless."
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <Panel>
              <Countdown to={new Date(now + 3 * 24 * HOUR + 4 * HOUR).toISOString()} serverTime={serverTime} />
              <Caption>Days out — bone, no seconds.</Caption>
            </Panel>
            <Panel>
              <Countdown to={new Date(now + 4 * HOUR + 12 * 60_000).toISOString()} serverTime={serverTime} />
              <Caption>Today — ember under 6h.</Caption>
            </Panel>
            <Panel>
              <Countdown to={new Date(now + 45 * 60_000).toISOString()} serverTime={serverTime} />
              <Caption>Last orders — sindoor under 1h, seconds appear.</Caption>
            </Panel>
            <Panel>
              <Countdown
                to={new Date(now - 2 * HOUR).toISOString()}
                serverTime={serverTime}
                pastLabel="Closed"
              />
              <Caption>Passed — chalk, counts up.</Caption>
            </Panel>
          </div>

          <Panel>
            <Eyebrow>Inline — for a dense list row</Eyebrow>
            <Countdown
              layout="inline"
              to={new Date(now + 90 * 60_000).toISOString()}
              serverTime={serverTime}
            />
            <Countdown
              layout="inline"
              label="Opens"
              pastLabel="Opened"
              to={new Date(now - 26 * HOUR).toISOString()}
              serverTime={serverTime}
            />
            <Countdown
              layout="inline"
              label="Reconcile by"
              to={new Date(now + 10 * HOUR).toISOString()}
              serverTime={serverTime}
            />
            <Countdown
              layout="inline"
              label="Event"
              to={new Date(now + 20 * HOUR).toISOString()}
              serverTime={serverTime}
            />
            <Caption>All four of a bet’s timestamps use the same component.</Caption>
          </Panel>
        </Section>

        {/* ------------------------------------------------------------------ */}
        {/* Added by F3. -------------------------------------------------------*/}
        <Section
          title="Bet timeline"
          note="One mark is active and ticks live — closesAt while OPEN, reconcileBy while CLOSED, eventAt while LOCKED, the dispute window while RESOLVED. The rest are plain dates: solid bone once passed, dashed chalk while still ahead."
        >
          <Panel>
            <Eyebrow>OPEN — closes is the active mark</Eyebrow>
            <BetTimeline
              status="OPEN"
              serverTime={serverTime}
              opensAt={new Date(now - 2 * 24 * HOUR).toISOString()}
              closesAt={new Date(now + 38 * HOUR).toISOString()}
              reconcileBy={new Date(now + 48 * HOUR).toISOString()}
              eventAt={new Date(now + 4 * 24 * HOUR).toISOString()}
              disputeWindowEndsAt={null}
            />
          </Panel>
          <Panel>
            <Eyebrow>CLOSED — reconcileBy joins the rail and is the active mark</Eyebrow>
            <BetTimeline
              status="CLOSED"
              serverTime={serverTime}
              opensAt={new Date(now - 4 * 24 * HOUR).toISOString()}
              closesAt={new Date(now - 3 * HOUR).toISOString()}
              reconcileBy={new Date(now + 7 * HOUR).toISOString()}
              eventAt={new Date(now + 20 * HOUR).toISOString()}
              disputeWindowEndsAt={null}
            />
          </Panel>
          <Panel>
            <Eyebrow>RESOLVED — dispute window is the active mark</Eyebrow>
            <BetTimeline
              status="RESOLVED"
              serverTime={serverTime}
              opensAt={new Date(now - 8 * 24 * HOUR).toISOString()}
              closesAt={new Date(now - 3 * 24 * HOUR).toISOString()}
              reconcileBy={new Date(now - 2 * 24 * HOUR).toISOString()}
              eventAt={new Date(now - 2 * 24 * HOUR).toISOString()}
              disputeWindowEndsAt={new Date(now + 17 * HOUR).toISOString()}
            />
          </Panel>
        </Section>

        {/* ------------------------------------------------------------------ */}
        <Section
          title="Status board"
          note="The one-line strip under a bet's title. Tinted per status; VOID replaces the generic meaning with the real reason and strikes it through."
        >
          <div className="flex flex-col gap-2">
            <StatusBoard status="OPEN" secondary="You’re in for ₹7,000" />
            <StatusBoard
              status="CLOSED"
              secondary={
                <span className="inline-flex items-baseline gap-1.5">
                  You still owe Dave <Money paise="200000" tone="sindoor" size="xs" />
                </span>
              }
            />
            <StatusBoard status="LOCKED" secondary="You’re not in this one." />
            <StatusBoard status="DISPUTED" secondary="Frozen until an admin rules." />
            <StatusBoard status="SETTLED" secondary="You got back ₹11,75,000" />
            <StatusBoard
              status="VOID"
              voidReason="Match was called off at half-time for a floodlight failure and never rescheduled. Everyone’s made whole."
            />
          </div>
        </Section>

        {/* ------------------------------------------------------------------ */}
        <Section
          title="Outcome row + position row"
          note="Label, pool, bettor count, odds, and a one-tap disclosure of who's in it — everything public (IDEA.md's “fully open”). Brass odds mark the outcome you backed, or the winner; every other row is bone."
        >
          <div className="flex flex-col gap-2">
            {DEMO_OUTCOMES.map((outcome) => (
              <OutcomeRow
                key={outcome.id}
                outcome={outcome}
                provisional={false}
                highlight={outcome.isWinner || outcome.id === "demo-out-arsenal"}
                defaultOpen={outcome.id === "demo-out-arsenal"}
                currentUserId="demo-dave"
              />
            ))}
          </div>
          <Caption>
            The Arsenal row is expanded by default (it’s “yours” in this demo) and its top
            position carries the red dot — Dave still owes ₹2,000 of his ₹7,000. The Spurs row
            shows the zero-money state: <Code>odds: null</Code> renders “—”, never a fabricated
            ratio.
          </Caption>

          <Panel>
            <Eyebrow>PositionRow on its own</Eyebrow>
            <div className="flex w-full flex-col divide-y divide-rule">
              <PositionRow position={DEMO_OUTCOMES[0].positions[0]} highlight />
              <PositionRow position={DEMO_OUTCOMES[0].positions[1]} />
            </div>
          </Panel>
        </Section>

        {/* ------------------------------------------------------------------ */}
        <Section
          title="Lock reveal"
          note="The payoff for the whole reconciliation phase. `<Odds>` already goes chalk → brass the instant `provisional` flips false — this is what makes that instant land as a moment: a staggered settle-into-focus plus a brass wipe, timed down the table. Respects prefers-reduced-motion globally; both end states are correct with zero motion."
        >
          <LockRevealDemo />
        </Section>

        {/* ------------------------------------------------------------------ */}
        <Section
          title="Figure"
          note="The base <Money> and <Odds> are built from. Use it directly for a number they don't cover, so it still obeys the rules."
        >
          <Rows>
            <Row label="Bettor count">
              <Figure size="sm">11</Figure>
            </Row>
            <Row label="Win rate">
              <Figure tone="moss">62%</Figure>
            </Row>
            <Row label="Provisional, non-numeric — approx off">
              <Figure provisional approx={false}>
                pending
              </Figure>
            </Row>
            <Row label="Every tone">
              <span className="flex flex-wrap gap-3">
                <Figure tone="bone">bone</Figure>
                <Figure tone="brass">brass</Figure>
                <Figure tone="chalk">chalk</Figure>
                <Figure tone="sindoor">sindoor</Figure>
                <Figure tone="moss">moss</Figure>
                <Figure tone="ember">ember</Figure>
              </span>
            </Row>
          </Rows>
        </Section>

        {/* ------------------------------------------------------------------ */}
        <Section title="App shell" note="Wordmark, room switcher, auth state. This page is inside one.">
          <div className="overflow-hidden rounded-md border border-rule">
            <AppShell rooms={ROOMS} currentRoomSlug="random" user={null}>
              <p className="font-sans text-xs text-chalk-dim">
                Signed out — the switcher is hidden and the only action is to sign in.
              </p>
            </AppShell>
          </div>
          <div className="overflow-hidden rounded-md border border-rule">
            <AppShell user={null} signInAction={false}>
              <p className="font-sans text-xs text-chalk-dim">
                <Code>signInAction={"{false}"}</Code> — for the sign-in screen itself, where the
                link would point at the page you’re already on.
              </p>
            </AppShell>
          </div>
        </Section>

        {/* ------------------------------------------------------------------ */}
        {/* Added by F2. -------------------------------------------------------*/}
        <Section
          title="Empty, error, loading"
          note="The quality floor: an error says what happened and what to do, and an empty room invites you to put a bet up. Never a spinner and a shrug."
        >
          <Caption>
            Empty is drawn as a dashed box on purpose — an empty board is the emptiest provisional
            thing there is, so it speaks the same language as a chalked number.
          </Caption>
          <EmptyState
            title="Nothing on the board"
            body="Quiet room. Put something up — two outcomes, a closing time, and what counts as the answer. It doesn’t have to be football."
            action={{ label: "Put a bet up", href: "#" }}
            secondary={{ label: "Get people in", href: "#" }}
          />
          <EmptyState
            title="No rooms yet"
            body="A room is just a group and its bets. Start one and send the link round."
            action={{ label: "Start a room", href: "#" }}
          />

          <Caption>
            Error renders the API’s own <Code>message</Code> — it’s human-readable and
            safe to show (API.md), so don’t paraphrase it into something vaguer at the call
            site. No retry where a retry can’t help: <Code>FORBIDDEN</Code> won’t fix
            itself on a second tap.
          </Caption>
          <ErrorState message="We couldn’t reach the book. Check your connection and try again." />
          <ErrorState
            message="Only an admin can hand out the invite link."
            action={{ label: "Back to the room", href: "#" }}
          />

          <Caption>Loading is chalk on the slate, not a spinner. It stops dead under reduced motion.</Caption>
          <SkeletonRows rows={3} />
          <Panel>
            <Eyebrow>Skeleton — for a bespoke shape</Eyebrow>
            <Skeleton className="h-8 w-48" />
            <Skeleton className="h-4 w-32" />
          </Panel>
        </Section>

        {/* ------------------------------------------------------------------ */}
        <Section
          title="Inputs and buttons"
          note="h-11 everywhere: one device, one thumb. The `touch` button size and the input are sized to match."
        >
          <Panel>
            <Eyebrow>Input</Eyebrow>
            <Input placeholder="you@example.com" className="w-full" />
            <Input defaultValue="Euros 2028" className="w-full" />
            <Input aria-invalid defaultValue="not-an-email" className="w-full" />
            <p className="font-sans text-xs text-sindoor">That doesn’t look like an email address.</p>
            <Input disabled placeholder="Disabled" className="w-full" />
            <Caption>
              text-base, not text-sm: iOS Safari zooms the viewport on focus for anything under
              16px, and that zoom is a horizontal scroll the floor says never happens.
            </Caption>
          </Panel>

          <Panel>
            <Eyebrow>Button — size=&quot;touch&quot;</Eyebrow>
            <div className="flex flex-wrap gap-2">
              <Button size="touch">Send me a link</Button>
              <Button size="touch" variant="outline">
                Try again
              </Button>
              <Button size="touch" variant="ghost" className="text-chalk">
                Use a different address
              </Button>
              <Button size="touch" disabled>
                Nothing typed yet
              </Button>
            </div>
            <Caption>
              Note what isn’t here: a brass button. Brass is only ever a number that’s
              actually true.
            </Caption>
          </Panel>
        </Section>

        {/* ------------------------------------------------------------------ */}
        <Section
          title="Copy, and who's who"
          note="The invite link is the app's front door — it gets pasted into WhatsApp, so a silent copy failure means someone never gets in and nobody finds out why."
        >
          <Panel>
            <Eyebrow>CopyButton</Eyebrow>
            <CopyButton value="https://jwbets.example/rooms/euros-2028/join?token=8f3ca41d9e7b45a2b60c" label="Copy invite link" />
            <CopyButton value="dave@okhdfcbank" label="dave@okhdfcbank" variant="outline" />
            <Caption>
              Tap it — it goes moss and says “Copied”, then falls back after two
              seconds. On an insecure origin the clipboard API isn’t there at all, and it
              says so instead of lying. F4 wants this for the UPI ID.
            </Caption>
          </Panel>

          <Panel>
            <Eyebrow>RoleBadge</Eyebrow>
            <div className="flex flex-wrap items-center gap-2">
              <RoleBadge role="ADMIN" />
              <span className="font-sans text-xs text-chalk-dim">
                MEMBER renders nothing — everyone in the room is one, and saying so on eighteen
                rows is noise.
              </span>
            </div>
            <Caption>
              Deliberately not brass. Admin is a job, not a rank; a room full of gold badges would
              spend the loudest colour in the system on an org chart.
            </Caption>
          </Panel>
        </Section>

        {/* ------------------------------------------------------------------ */}
        <Section title="Type" note="The board shouts, the voice explains, the ledger records.">
          <Panel>
            <Eyebrow>Display — Big Shoulders</Eyebrow>
            <p className="font-display text-3xl font-bold leading-tight tracking-wide text-bone">
              Will Dave text his ex before Christmas?
            </p>
            <Caption>Bet titles, room names, screen headings. Condensed, so long titles fit at 390px.</Caption>
          </Panel>
          <Panel>
            <Eyebrow>Body — Instrument Sans</Eyebrow>
            <p className="max-w-prose font-sans text-sm leading-relaxed text-chalk">
              Counts if he sends any message to Priya before 25 Dec, 11:59 pm. Screenshot required.
              A like on a story doesn’t count and you know it.
            </p>
            <Caption>Everything you read as a sentence. Labels, buttons, criteria.</Caption>
          </Panel>
          <Panel>
            <Eyebrow>Ledger — IBM Plex Mono</Eyebrow>
            <div className="flex flex-col font-mono text-sm text-bone">
              <span>₹5,000</span>
              <span>₹1,20,000</span>
              <span>₹1,23,45,678</span>
            </div>
            <Caption>
              Every number, amount and timestamp. Tabular figures, so columns line up on F3’s
              outcome table and F5’s 20-row reconcile screen.
            </Caption>
          </Panel>
        </Section>

        {/* ------------------------------------------------------------------ */}
        {/* Added by F5. -------------------------------------------------------*/}
        <Section
          title="Checkbox"
          note="F5's staging model: checked = 'selected, not yet confirmed'. Never moss — moss belongs to the server's own CONFIRMED, not to a tick."
        >
          <Panel>
            <div className="flex items-center gap-3">
              <Checkbox id="ks-cb-1" />
              <label htmlFor="ks-cb-1" className="font-sans text-sm text-bone">
                Unchecked
              </label>
            </div>
            <div className="flex items-center gap-3">
              <Checkbox id="ks-cb-2" defaultChecked />
              <label htmlFor="ks-cb-2" className="font-sans text-sm text-bone">
                Checked — staged, not confirmed
              </label>
            </div>
            <div className="flex items-center gap-3">
              <Checkbox id="ks-cb-3" disabled />
              <label htmlFor="ks-cb-3" className="font-sans text-sm text-chalk-dim">
                Disabled — already confirmed, moss-dimmed elsewhere
              </label>
            </div>
          </Panel>
        </Section>

        {/* ------------------------------------------------------------------ */}
        <Section
          title="Alert dialog"
          note="Reserved for an irreversible money action — F5's per-row void, lock, resolve, void-the-bet. Not used for the routine bulk-confirm: the staging list is its own review surface."
        >
          <Panel>
            <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button size="touch" variant="destructive">
                  Void Sam’s ₹5,000
                </Button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>Void this contribution?</AlertDialogTitle>
                  <AlertDialogDescription>
                    Sam’s ₹5,000 on Saka will be marked as never sent. His other ₹5,000 on Saka
                    is unaffected. There’s no undo.
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>Cancel</AlertDialogCancel>
                  <AlertDialogAction className="bg-sindoor/90 text-bone hover:bg-sindoor">
                    Void it
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          </Panel>
        </Section>

        {/* ------------------------------------------------------------------ */}
        <Section
          title="Lock summary"
          note="One shape, two sources (F5): the dialog renders the client's own buildLockPreview(); the post-commit panel renders the server's returned lockSummary — never the client's copy. Dashed before, .rule-solid after."
        >
          <LockSummaryDemo />
        </Section>

        {/* ------------------------------------------------------------------ */}
        {/* Added by F6. -------------------------------------------------------*/}
        <Section
          title="Dispute panel"
          note="The unmissable frozen treatment: sindoor, the pool held (sindoor + dashed — frozen money looks frozen, not merely provisional), the reason quoted, and one plain sentence per raisedAgainst polarity of what a ruling does. Resolved disputes drop to quiet history rows with the admin's note."
        >
          <Caption>Open, raised against a RESOLVED result — uphold refunds, reject lets it stand.</Caption>
          <DisputePanel
            disputes={[DEMO_DISPUTE_RESOLVED]}
            poolPaise="4400000"
            winningOutcomeLabel="Yes"
            cta={
              <Button size="touch" variant="destructive" asChild>
                <a href="#">Rule on it →</a>
              </Button>
            }
          />

          <Caption>Open, raised against a creator VOID — uphold reverses the call-off, reject confirms it. No winner was called, so the copy falls back to “the called result”.</Caption>
          <DisputePanel
            disputes={[DEMO_DISPUTE_VOID]}
            poolPaise="1150000"
            winningOutcomeLabel={null}
            cta={<p className="font-sans text-xs text-chalk-dim">Someone other than you settles this one.</p>}
          />

          <Caption>Resolved — upheld, then rejected. Quieter, with the verdict and the admin’s reasoning.</Caption>
          <DisputePanel disputes={[DEMO_DISPUTE_UPHELD]} poolPaise="4400000" winningOutcomeLabel="Yes" />
          <DisputePanel disputes={[DEMO_DISPUTE_REJECTED]} poolPaise="2400000" winningOutcomeLabel="Arsenal" />
        </Section>

        {/* ------------------------------------------------------------------ */}
        <Section
          title="Consequence copy"
          note="The four-cell table from docs/API.md, in one tested place (lib/dispute-consequences.ts). The raise screen and both queue dialogs render these exact words, so a bettor and an admin read the same thing."
        >
          <div className="grid gap-3 sm:grid-cols-2">
            {(["RESOLVED", "VOID"] as const).map((against) => {
              const c = disputeConsequences(against, against === "RESOLVED" ? "Arsenal" : "the called result");
              return (
                <Panel key={against}>
                  <Eyebrow>raisedAgainst: {against}</Eyebrow>
                  <p className="font-sans text-xs leading-relaxed text-chalk">
                    <span className="font-medium text-moss">{c.uphold.label}: </span>
                    {c.uphold.body}
                  </p>
                  <p className="font-sans text-xs leading-relaxed text-chalk">
                    <span className="font-medium text-sindoor">{c.reject.label}: </span>
                    {c.reject.body}
                  </p>
                </Panel>
              );
            })}
          </div>
        </Section>

        {/* ------------------------------------------------------------------ */}
        <Section
          title="Creator reputation"
          note="One line next to a creator's name — the only enforcement the app has. Non-blocking: it fetches on its own and renders nothing on loading or error, so it never delays or breaks a screen. Clean is quiet; money owed goes ember; a dispute upheld goes sindoor. (These fetch live from the mock by user id.)"
        >
          <Panel>
            <Eyebrow>Spotless — Dave, 14/14</Eyebrow>
            <CreatorRep slug="euros-2028" userId="clx0user0001" />
          </Panel>
          <Panel>
            <Eyebrow>Slow — settles, but takes about a week</Eyebrow>
            <CreatorRep slug="euros-2028" userId="clx0user0002" />
          </Panel>
          <Panel>
            <Eyebrow>Ember — a payout still owed</Eyebrow>
            <CreatorRep slug="euros-2028" userId="clx0user0003" />
          </Panel>
          <Panel>
            <Eyebrow>Sindoor — a dispute upheld against them</Eyebrow>
            <CreatorRep slug="euros-2028" userId="clx0user0005" />
          </Panel>
          <Panel>
            <Eyebrow>New — no track record</Eyebrow>
            <CreatorRep slug="euros-2028" userId="clx0user0009" />
          </Panel>
        </Section>

        {/* ------------------------------------------------------------------ */}
        <Section
          title="Leaderboard"
          note="Settled-only P&L. The one brass figure on the screen is the leader's net on the podium; the ladder's nets are moss (up) / sindoor (down), and the callouts match. Everything final — no chalk, no dashes."
        >
          <PodiumCard row={LB_PODIUM} roomSlug="euros-2028" />

          <Panel>
            <Eyebrow>Ladder — up, down, and “you”</Eyebrow>
            <div className="flex w-full flex-col divide-y divide-rule">
              <LeaderRow row={LB_UP} />
              <LeaderRow row={LB_YOU} isYou />
              <LeaderRow row={LB_DOWN} />
            </div>
          </Panel>

          <div className="grid gap-3 sm:grid-cols-2">
            <CalloutCard kind="biggestWin" row={LB_PODIUM} roomSlug="euros-2028" />
            <CalloutCard kind="worstCall" row={LB_DOWN} roomSlug="euros-2028" />
          </div>

          <Caption>Empty — nothing has settled yet.</Caption>
          <EmptyState
            title="Nothing settled yet"
            body="The ledger starts when the first pot pays out. Get a bet over the line and this fills up."
          />
        </Section>

        {/* ------------------------------------------------------------------ */}
        <Section title="Palette" note="Each colour has exactly one job. Brass is the discipline test: it never touches a button, only a number that's actually true.">
          <ul className="flex flex-col divide-y divide-rule rounded-md border border-rule bg-panel">
            {PALETTE.map((c) => (
              <li key={c.name} className="flex items-center gap-3 p-2.5">
                <span
                  aria-hidden="true"
                  style={{ backgroundColor: c.hex }}
                  className="size-8 shrink-0 rounded-sm border border-rule-strong"
                />
                <span className="flex min-w-0 flex-1 flex-col">
                  <code className="font-mono text-xs text-bone">{c.name}</code>
                  <span className="font-sans text-xs text-chalk-dim">{c.job}</span>
                </span>
                <code className="shrink-0 font-mono text-[11px] uppercase text-chalk">{c.hex}</code>
              </li>
            ))}
          </ul>
        </Section>
      </div>
    </AppShell>
  );
}

/* -------------------------------------------------------------------------- */
/* Kitchen-sink furniture. Local on purpose — these are not app components.     */
/* -------------------------------------------------------------------------- */

function Section({
  title,
  note,
  children,
}: {
  title: string;
  note?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="flex flex-col gap-3">
      <div className="flex flex-col gap-1 border-b border-rule pb-2">
        <h2 className="font-display text-2xl font-semibold leading-none tracking-wide text-bone">
          {title}
        </h2>
        {note && <p className="max-w-prose font-sans text-xs leading-relaxed text-chalk-dim">{note}</p>}
      </div>
      {children}
    </section>
  );
}

function Panel({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex flex-col items-start gap-1.5 rounded-md border border-rule bg-panel p-4">
      {children}
    </div>
  );
}

function Rows({ children }: { children: React.ReactNode }) {
  return (
    <ul className="flex flex-col divide-y divide-rule rounded-md border border-rule bg-panel">
      {children}
    </ul>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <li className="flex items-center justify-between gap-4 p-3">
      <span className="font-sans text-xs text-chalk-dim">{label}</span>
      {children}
    </li>
  );
}

function Eyebrow({ children }: { children: React.ReactNode }) {
  return (
    <span className="font-sans text-[10px] font-medium uppercase tracking-[0.12em] text-chalk-dim">
      {children}
    </span>
  );
}

function Caption({ children }: { children: React.ReactNode }) {
  return <p className="font-sans text-xs leading-relaxed text-chalk-dim">{children}</p>;
}

function Code({ children }: { children: React.ReactNode }) {
  return <code className="font-mono text-[0.92em] text-chalk">{children}</code>;
}
