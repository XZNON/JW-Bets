import { AppShell } from "@/components/app-shell";
import { Countdown } from "@/components/countdown";
import { Money } from "@/components/money";
import { Odds } from "@/components/odds";
import { Figure, ProvisionalNote, ProvisionalTag } from "@/components/provisional";
import { BET_STATUS_COPY, StatusBadge, type BetStatus } from "@/components/status-badge";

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
            <Caption>All four of a bet&rsquo;s timestamps use the same component.</Caption>
          </Panel>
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
              A like on a story doesn&rsquo;t count and you know it.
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
              Every number, amount and timestamp. Tabular figures, so columns line up on F3&rsquo;s
              outcome table and F5&rsquo;s 20-row reconcile screen.
            </Caption>
          </Panel>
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
