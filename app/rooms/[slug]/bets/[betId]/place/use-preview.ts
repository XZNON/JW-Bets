"use client";

import { useEffect, useRef, useState } from "react";
import { getOddsPreview, type BetMockScenario } from "@/mocks/api";
import { ApiError, type OddsPreview } from "@/types/api";

/**
 * The live odds preview — the reason this screen exists. Deliberately NOT
 * `useAsync` (hooks/use-async.ts): that hook derives `loading` whenever its
 * `key` changes, and the key here has to include the amount, so every keystroke
 * would blank the hero figure. That's structural, not tunable — see F4's brief
 * §3 "The live preview hook".
 *
 * Local to this screen rather than shared: the "retain last-good across a
 * debounce" behaviour doesn't demo in a kitchen-sink tile, and no other screen
 * previews. Promote it if a second screen ever needs it.
 *
 * The rule: never blank a figure we already have. The last good preview
 * survives the next request, marked stale, and just dims.
 */

const DEBOUNCE_MS = 150; // shorter than a deliberate keystroke, longer than a fumble

export interface PreviewState {
  /** Last good preview. Survives keystrokes AND failures — never reset to null on its own. */
  data: OddsPreview | null;
  /** `data` doesn't describe what's currently typed. */
  stale: boolean;
  pending: boolean;
  /** Separate from `data`, so a `BET_CLOSED` rejection doesn't erase the figures. */
  error: ApiError | null;
}

const EMPTY: PreviewState = { data: null, stale: false, pending: false, error: null };

export function usePreview(
  betId: string,
  outcomeId: string | null,
  amountPaise: bigint | null,
  scenario: BetMockScenario
): PreviewState {
  const [state, setState] = useState<PreviewState>(EMPTY);
  // Monotonic: only the newest response may paint, closing the races the
  // debounce alone doesn't catch (a slow response landing after a faster one).
  const seq = useRef(0);

  const wanted = outcomeId && amountPaise !== null && amountPaise > 0n ? `${outcomeId}:${amountPaise}` : null;

  useEffect(() => {
    seq.current += 1;
    const id = seq.current;

    // This hook's entire reason to exist is starting a debounced, cancellable
    // request and reflecting its lifecycle (pending / stale / resolved) back
    // into state — an external-system subscription, which is exactly what
    // `useEffect` is for, even though the lifecycle's first tick has to update
    // state synchronously to avoid a stale paint. See F4 brief §3.
    if (!wanted) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setState(EMPTY);
      return;
    }

    setState((s) => ({ data: s.data, stale: s.data !== null, pending: true, error: null }));

    const timer = window.setTimeout(() => {
      getOddsPreview(betId, outcomeId!, amountPaise!.toString(), scenario).then(
        (data) => {
          if (id === seq.current) setState({ data, stale: false, pending: false, error: null });
        },
        (e) => {
          if (id !== seq.current) return;
          setState((s) => ({
            data: s.data,
            stale: true,
            pending: false,
            error: e instanceof ApiError ? e : null,
          }));
        }
      );
    }, DEBOUNCE_MS);

    return () => window.clearTimeout(timer);
  }, [betId, wanted, scenario, outcomeId, amountPaise]);

  return state;
}
