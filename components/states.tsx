import Link from "next/link";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/**
 * Empty, error and loading — designed once, here, so they're the same everywhere.
 *
 * docs/DESIGN.md's quality floor: "Empty and error states are designed, not a
 * spinner and a shrug. An error says what happened and what to do; it doesn't
 * apologise and it's never vague." And the voice is mates giving each other stick
 * — nobody here needs persuading, so an empty room gets a nudge, not a pitch.
 *
 * The chalk rule shows up here too, and it's the reason these aren't just centred
 * grey text: an empty state is a slate with nothing on it, so it's drawn as a
 * dashed box — the same "nothing true here yet" language as a provisional figure.
 */

/* -------------------------------------------------------------------------- */
/* Empty                                                                       */
/* -------------------------------------------------------------------------- */

export interface EmptyStateProps {
  /** Display face, short. "Nothing on the board." */
  title: string;
  /** One sentence. What this screen would have shown, and what to do about it. */
  body: string;
  action?: { label: string; href: string };
  /** A second, quieter way out. */
  secondary?: { label: string; href: string };
  className?: string;
}

export function EmptyState({ title, body, action, secondary, className }: EmptyStateProps) {
  return (
    <div
      className={cn(
        // Dashed, because an empty board is the emptiest provisional thing there is.
        "flex flex-col items-center gap-3 rounded-md border border-dashed border-rule-strong",
        "bg-panel/40 px-6 py-10 text-center",
        className
      )}
    >
      <h2 className="font-display text-2xl font-semibold leading-none tracking-wide text-bone">
        {title}
      </h2>
      <p className="max-w-[38ch] font-sans text-sm leading-relaxed text-chalk">{body}</p>

      {(action || secondary) && (
        <div className="mt-1 flex flex-wrap items-center justify-center gap-2">
          {action && (
            <Button asChild size="touch">
              <Link href={action.href}>{action.label}</Link>
            </Button>
          )}
          {secondary && (
            <Button asChild size="touch" variant="ghost">
              <Link href={secondary.href} className="text-chalk">
                {secondary.label}
              </Link>
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Error                                                                       */
/* -------------------------------------------------------------------------- */

export interface ErrorStateProps {
  /**
   * The API's own `message` — human-readable and safe to show, per API.md. Pass it
   * straight through; don't paraphrase it into something vaguer at the call site.
   */
  message: string;
  /** Omit when retrying can't help (FORBIDDEN won't fix itself on a second tap). */
  onRetry?: () => void;
  /** For when the way out is a link rather than a retry. */
  action?: { label: string; href: string };
  className?: string;
}

export function ErrorState({ message, onRetry, action, className }: ErrorStateProps) {
  return (
    <div
      className={cn(
        "flex flex-col items-start gap-3 rounded-md border border-sindoor/40 bg-sindoor/[0.06] p-4",
        className
      )}
    >
      <div className="flex flex-col gap-1">
        <span className="font-sans text-[10px] font-medium uppercase tracking-[0.12em] text-sindoor">
          Didn’t load
        </span>
        <p className="font-sans text-sm leading-relaxed text-bone">{message}</p>
      </div>

      {(onRetry || action) && (
        <div className="flex flex-wrap gap-2">
          {onRetry && (
            <Button size="touch" variant="outline" onClick={onRetry}>
              Try again
            </Button>
          )}
          {action && (
            <Button asChild size="touch" variant="ghost">
              <Link href={action.href} className="text-chalk">
                {action.label}
              </Link>
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Loading                                                                     */
/* -------------------------------------------------------------------------- */

/**
 * Chalk marks on the slate, not a spinner. It pulses at the board's own tempo and
 * — like everything else here — stops dead under `prefers-reduced-motion`, which
 * globals.css already handles globally.
 */
export function Skeleton({ className, ...props }: React.ComponentPropsWithoutRef<"div">) {
  return (
    <div
      aria-hidden="true"
      className={cn("animate-pulse rounded-sm bg-rule/80", className)}
      {...props}
    />
  );
}

/**
 * A loading list. `aria-busy` plus one live message, rather than a skeleton per row
 * — a screen reader should hear "loading", not eleven empty list items.
 */
export function SkeletonRows({ rows = 3, className }: { rows?: number; className?: string }) {
  return (
    <div
      role="status"
      aria-busy="true"
      className={cn("flex flex-col divide-y divide-rule rounded-md border border-rule bg-panel", className)}
    >
      <span className="sr-only">Loading…</span>
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="flex items-center gap-3 p-3">
          <div className="flex min-w-0 flex-1 flex-col gap-2">
            <Skeleton className="h-4 w-[55%]" />
            <Skeleton className="h-3 w-[35%]" />
          </div>
          <Skeleton className="h-4 w-14 shrink-0" />
        </div>
      ))}
    </div>
  );
}
