"use client";

import { useCallback, useEffect, useState } from "react";
import { ApiError } from "@/types/api";

/**
 * One read, three states, plus a retry. Every screen that loads data uses this, so
 * "loading" and "error" are the same shape everywhere and can't quietly become a
 * spinner and a shrug on the one screen nobody reviewed.
 *
 * `error` is always an `ApiError`, so a screen can branch on `.code` (FORBIDDEN vs
 * NOT_ADMIN vs a dead network) and render the contract's own `message` rather than
 * inventing copy per call site.
 *
 * At I1 this doesn't change: only the function passed in stops being a mock.
 *
 * **`key` identifies the request, not the function** — `"room:euros-2028"`. Every
 * input the read depends on goes in it. It's a string rather than a dependency
 * array because a stale response has to be discardable by identity: when the key
 * changes, the old result is *not* this screen's answer any more, and the hook
 * shows loading again without anyone having to remember to reset it.
 */

export type AsyncState<T> =
  | { status: "loading"; data: null; error: null }
  | { status: "ready"; data: T; error: null }
  | { status: "error"; data: null; error: ApiError };

export interface UseAsyncResult<T> {
  state: AsyncState<T>;
  /** Re-runs the read. Wired to every error state's "Try again". */
  retry: () => void;
}

const LOADING = { status: "loading", data: null, error: null } as const;

export function useAsync<T>(fn: () => Promise<T>, key: string): UseAsyncResult<T> {
  const [nonce, setNonce] = useState(0);
  const [result, setResult] = useState<{ key: string; state: AsyncState<T> } | null>(null);

  const requestKey = `${key}#${nonce}`;

  useEffect(() => {
    let live = true;

    fn().then(
      (data) => {
        // `live` drops a response the user has navigated away from; the key check
        // makes the drop total — a slow read for room A must never paint itself
        // over room B just because it landed last.
        if (live) setResult({ key: requestKey, state: { status: "ready", data, error: null } });
      },
      (e: unknown) => {
        if (live) setResult({ key: requestKey, state: { status: "error", data: null, error: toApiError(e) } });
      }
    );

    return () => {
      live = false;
    };
    // `fn` is an inline closure — a new identity every render — so it can't be a
    // dependency without re-firing the read forever. `key` is the caller's promise
    // about what `fn` actually depends on; that's the whole contract of this hook.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [requestKey]);

  // Derived, not stored: a result for a previous key is stale by definition, so
  // "loading" falls out of the comparison rather than being set by an effect.
  const state: AsyncState<T> = result?.key === requestKey ? result.state : LOADING;

  const retry = useCallback(() => setNonce((n) => n + 1), []);

  return { state, retry };
}

/**
 * Anything that isn't an `ApiError` is a bug in this app, not a message for the
 * user — a thrown `TypeError` must not be rendered as though the server said it.
 * It becomes a generic, honest failure and the real one goes to the console.
 */
function toApiError(e: unknown): ApiError {
  if (e instanceof ApiError) return e;
  console.error("Unexpected non-ApiError rejection:", e);
  return new ApiError({
    code: "NOT_FOUND",
    message: "Something broke on our end. Try again.",
  });
}
