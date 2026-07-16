import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

/**
 * THE SIGNATURE ELEMENT. Read docs/DESIGN.md before touching this.
 *
 * A bar tab is chalked up, then inked when it's settled. That's the whole system:
 *
 *   chalk + dashed rule + `~`  =  not true yet
 *   bone/brass, solid, sharp   =  true
 *
 * Why it matters here specifically: this app is pari-mutuel, so odds while a bet is
 * OPEN are a *function of the pool*, not a promise — they move every time anyone
 * else bets. IDEA.md is blunt about the consequence: "if you put a number next to
 * someone's money they will take it seriously no matter what you intended."
 * So provisional carries THREE redundant cues, because at 390px in a pub, drunk,
 * with 30 seconds on the clock, one is not enough.
 *
 * Note the hierarchy: `true` is the plain default and provisional is the *marked*
 * state. The app treats truth as normal and softness as annotated, never the reverse.
 */

export type FigureTone = "bone" | "brass" | "chalk" | "sindoor" | "moss" | "ember";

const toneClass: Record<FigureTone, string> = {
  bone: "text-bone",
  /** THE number — final odds, your payout. One or two per screen, never more. */
  brass: "text-brass",
  chalk: "text-chalk",
  sindoor: "text-sindoor",
  moss: "text-moss",
  ember: "text-ember",
};

const figureVariants = cva("font-mono whitespace-nowrap", {
  variants: {
    size: {
      xs: "text-xs",
      sm: "text-sm",
      md: "text-base",
      lg: "text-2xl -tracking-[0.01em]",
      /** The hero figure. One per screen. */
      xl: "text-4xl -tracking-[0.02em]",
    },
    provisional: {
      true: "chalk-dust rule-dashed font-normal",
      false: "font-medium",
    },
  },
  defaultVariants: { size: "md", provisional: false },
});

export interface FigureProps
  extends Omit<React.ComponentPropsWithoutRef<"span">, "children">,
    Omit<VariantProps<typeof figureVariants>, "provisional"> {
  /** Renders as chalk: soft, dusty, dashed, `~`-prefixed. */
  provisional?: boolean;
  tone?: FigureTone;
  /** Show the `~`. Defaults to on when provisional; turn off for non-numeric children. */
  approx?: boolean;
  children: React.ReactNode;
}

/**
 * The base every figure in the app is built from. You usually want `<Money>` or
 * `<Odds>` instead — reach for `<Figure>` directly only for a number those two
 * don't cover (a bettor count, a percentage), so it still obeys the same rules.
 */
export function Figure({
  provisional = false,
  tone = "bone",
  size,
  approx,
  className,
  children,
  ...props
}: FigureProps) {
  // Resolved here rather than by class order: a `tone` variant and a `provisional`
  // variant both emitting `text-*` would leave the winner up to twMerge's ordering,
  // which is exactly the kind of quiet cancellation that makes a real number look
  // provisional (or worse, the reverse).
  const effectiveTone: FigureTone = provisional ? "chalk" : tone;
  const showApprox = approx ?? provisional;

  return (
    <span
      data-provisional={provisional || undefined}
      className={cn(figureVariants({ size, provisional }), toneClass[effectiveTone], className)}
      {...props}
    >
      {showApprox && (
        <>
          {/* "tilde five thousand" helps nobody. */}
          <span className="sr-only">about </span>
          <span aria-hidden="true">~</span>
        </>
      )}
      {children}
    </span>
  );
}

/**
 * The tag half of "greyed, tagged, obviously soft" (IDEA.md). Sits next to a
 * *group* of provisional figures — a section heading, a panel — so the per-figure
 * treatment doesn't have to carry the explanation on its own.
 */
export function ProvisionalTag({
  className,
  children = "Provisional",
  ...props
}: React.ComponentPropsWithoutRef<"span">) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-sm border border-dashed border-chalk/50",
        "px-1.5 py-0.5 font-sans text-[10px] font-medium uppercase tracking-[0.09em] text-chalk",
        className
      )}
      {...props}
    >
      {children}
    </span>
  );
}

/**
 * The plain-English version, for where a provisional number is the point of the
 * screen and a tag alone is too terse. Deliberately not apologetic — this is how
 * pari-mutuel works, it isn't a defect.
 */
export function ProvisionalNote({
  className,
  children = "These odds move every time anyone bets. They're real at lock, not before.",
  ...props
}: React.ComponentPropsWithoutRef<"p">) {
  return (
    <p className={cn("font-sans text-xs leading-relaxed text-chalk-dim", className)} {...props}>
      {children}
    </p>
  );
}
