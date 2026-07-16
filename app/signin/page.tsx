"use client";

import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import { MailCheck } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { signInWithEmail } from "@/mocks/api";
import { isApiError } from "@/types/api";

/**
 * Getting in. One field, one button, then "check your email". No passwords anywhere
 * — there is nothing here to forget, reset, or reuse from another site.
 *
 * The one rule that shapes this screen: **it never learns whether the address
 * existed, and must not imply it did** (docs/API.md). So there is no "no account
 * found", no "welcome back", and no branch to write — every plausible address gets
 * the same answer. That's not vagueness, it's the contract: the group is private,
 * and whether someone's in it isn't something a stranger with a form should be able
 * to find out.
 *
 * `callbackUrl` carries through, so a WhatsApp invite link that bounces off auth
 * lands you back on the room you were sent to rather than on a generic home screen.
 */

type Phase = { name: "form" } | { name: "sending" } | { name: "sent"; email: string };

export default function SignInPage() {
  return (
    // useSearchParams needs a Suspense boundary to keep the route statically
    // renderable. The fallback is the same shell, so nothing jumps on hydration.
    <Suspense fallback={<AppShell user={null} signInAction={false}>{null}</AppShell>}>
      <SignIn />
    </Suspense>
  );
}

function SignIn() {
  const searchParams = useSearchParams();
  const callbackUrl = searchParams.get("callbackUrl") ?? "/rooms";

  const [email, setEmail] = useState("");
  const [phase, setPhase] = useState<Phase>({ name: "form" });
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setPhase({ name: "sending" });

    try {
      // At I1: signIn("email", { email, callbackUrl }) via the Auth.js client.
      await signInWithEmail(email, callbackUrl);
      setPhase({ name: "sent", email: email.trim() });
    } catch (err) {
      // The only rejection that exists here is a malformed address — a typo, not a
      // disclosure. Anything else and we'd be leaking the thing above.
      setError(isApiError(err) ? (err.fields.email ?? err.message) : "Couldn’t send that. Try again.");
      setPhase({ name: "form" });
    }
  }

  return (
    // signInAction off: this IS the sign-in.
    <AppShell user={null} signInAction={false}>
      <div className="mx-auto flex max-w-sm flex-col gap-6 py-10">
        {phase.name === "sent" ? (
          <CheckYourEmail
            email={phase.email}
            onBack={() => {
              setPhase({ name: "form" });
              setError(null);
            }}
          />
        ) : (
          <>
            <header className="flex flex-col gap-2">
              <h1 className="font-display text-4xl font-bold leading-none tracking-wide text-bone">
                The book
              </h1>
              <p className="font-sans text-sm leading-relaxed text-chalk">
                Who’s in, for how much, and whether it’s real yet. Put your email in and
                we’ll send you a link — no password to forget.
              </p>
            </header>

            <form onSubmit={onSubmit} className="flex flex-col gap-3" noValidate>
              <label htmlFor="email" className="sr-only">
                Email address
              </label>
              <Input
                id="email"
                name="email"
                type="email"
                inputMode="email"
                autoComplete="email"
                autoFocus
                required
                placeholder="you@example.com"
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  if (error) setError(null);
                }}
                aria-invalid={error ? true : undefined}
                aria-describedby={error ? "email-error" : undefined}
                disabled={phase.name === "sending"}
              />

              {error && (
                <p id="email-error" role="alert" className="font-sans text-xs text-sindoor">
                  {error}
                </p>
              )}

              <Button
                type="submit"
                size="touch"
                // Nothing to submit is not an error worth shouting about; it's just
                // not a tap yet.
                disabled={phase.name === "sending" || email.trim().length === 0}
              >
                {phase.name === "sending" ? "Sending…" : "Send me a link"}
              </Button>
            </form>
          </>
        )}
      </div>
    </AppShell>
  );
}

/**
 * Not a dead end: the two things that actually go wrong here are a typo in the
 * address and a link in the spam folder, so both have an answer on screen. No
 * countdown on a resend — that's a security theatre pattern from apps with
 * something to protect from strangers, and this is fifteen mates.
 */
function CheckYourEmail({ email, onBack }: { email: string; onBack: () => void }) {
  return (
    <div className="flex flex-col items-start gap-4">
      <span
        aria-hidden="true"
        className="flex size-11 items-center justify-center rounded-md border border-moss/40 bg-moss/10 text-moss"
      >
        <MailCheck className="size-5" />
      </span>

      <div className="flex flex-col gap-2">
        <h1 className="font-display text-4xl font-bold leading-none tracking-wide text-bone">
          Check your email
        </h1>
        <p className="font-sans text-sm leading-relaxed text-chalk">
          If <span className="font-mono text-bone">{email}</span> is on the books, there’s a link
          in it now. Tap it on this phone and you’re in.
        </p>
        <p className="font-sans text-xs leading-relaxed text-chalk-dim">
          It can take a minute. Check spam before you swear at anyone.
        </p>
      </div>

      <Button variant="ghost" size="touch" onClick={onBack} className="-ml-4 text-chalk">
        Use a different address
      </Button>
    </div>
  );
}
