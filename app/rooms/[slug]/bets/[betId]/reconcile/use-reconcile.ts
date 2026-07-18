"use client";

import { useEffect, useState } from "react";
import { useAsync } from "@/hooks/use-async";
import {
  confirmContributionsBulk,
  getReconcile,
  voidContribution,
  type MockScenario,
} from "@/mocks/api";
import type { ReconcileRow, ReconcileTotals } from "@/types/api";

/**
 * The console's `useAsync` answer (F5's brief): keyed once per load — `reload()`
 * bumps a tick, but a mutation never re-keys, or the list would blank under a
 * thumb mid-bulk-confirm. Rows are patched in place by id from each mutation's
 * own response; `totals` is replaced wholesale from the server's own count,
 * never re-derived client-side. The order the server sent is frozen for the
 * lifetime of one load — this hook never sorts, and a reload IS the re-sort
 * (the server sorts outstanding-first on every `GET /reconcile`).
 */
export function useReconcile(betId: string, scenario: MockScenario) {
  const [reloadTick, setReloadTick] = useState(0);
  const { state, retry } = useAsync(
    () => getReconcile(betId, scenario),
    `reconcile:${betId}:${scenario}:${reloadTick}`,
  );

  const [rows, setRows] = useState<ReconcileRow[] | null>(null);
  const [totals, setTotals] = useState<ReconcileTotals | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [failures, setFailures] = useState<Map<string, string>>(new Map());
  const [confirming, setConfirming] = useState(false);
  const [loadedAt, setLoadedAt] = useState<number | null>(null);
  /** Every staged id came back in `failed[]` on the last bulk confirm — the
   * client's whole picture is wrong (usually: somebody else just locked it).
   * The panel should stop trusting this screen and re-read `getBet`. */
  const [allFailed, setAllFailed] = useState(false);

  // Fires exactly once per successful load (identity of `state.data` only
  // changes on a fresh fetch, never on a mutation) — this is where the frozen
  // order is captured. Selection is deliberately NOT preserved across a
  // reload: a staged id whose server state has moved on is a worse lie than
  // losing five taps (F5's brief).
  useEffect(() => {
    if (state.status !== "ready") return;
    setRows(state.data.rows);
    setTotals(state.data.totals);
    setSelected(new Set());
    setFailures(new Map());
    setLoadedAt(Date.now());
  }, [state.status, state.data]);

  function toggleSelect(contributionId: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(contributionId)) next.delete(contributionId);
      else next.add(contributionId);
      return next;
    });
  }

  function clearSelection() {
    setSelected(new Set());
  }

  function selectAllSent() {
    if (!rows) return;
    setSelected(new Set(rows.filter((r) => r.status === "SENT").map((r) => r.contributionId)));
  }

  /**
   * Bulk-commits every staged id in one call — not a loop of single confirms,
   * so one already-confirmed row (someone else's tap landing first) can't
   * doom the other nineteen. `failed[]` entries mean the client's picture is
   * stale: those rows are deselected (retrying is doomed) and get the
   * server's own message pinned under them; `confirmed[]` rows go moss in
   * place; `totals` from the response is authoritative regardless.
   */
  async function confirmSelected() {
    if (!rows || selected.size === 0) return;
    setConfirming(true);
    try {
      const ids = [...selected];
      const res = await confirmContributionsBulk(betId, ids);
      const now = new Date().toISOString();
      setAllFailed(ids.length > 0 && res.failed.length === ids.length);

      setRows((prev) =>
        prev
          ? prev.map((r) =>
              res.confirmed.includes(r.contributionId)
                ? { ...r, status: "CONFIRMED", confirmedAt: now }
                : r,
            )
          : prev,
      );
      setTotals(res.totals);

      const failMap = new Map(res.failed.map((f) => [f.id, f.message]));
      setFailures(failMap);
      setSelected((prev) => {
        const next = new Set(prev);
        for (const id of res.confirmed) next.delete(id);
        for (const id of failMap.keys()) next.delete(id);
        return next;
      });
    } finally {
      setConfirming(false);
    }
  }

  /** Per-row void, off the staging model entirely — its own confirm dialog. */
  async function voidOne(contributionId: string): Promise<void> {
    const res = await voidContribution(contributionId);
    setRows((prev) =>
      prev
        ? prev.map((r) =>
            r.contributionId === contributionId
              ? { ...r, status: "VOID", voidedAt: res.contribution.voidedAt ?? new Date().toISOString() }
              : r,
          )
        : prev,
    );
    setTotals(res.totals);
  }

  function reload() {
    setReloadTick((t) => t + 1);
  }

  return {
    state,
    retry,
    reload,
    loadedAt,
    rows,
    totals,
    selected,
    toggleSelect,
    clearSelection,
    selectAllSent,
    failures,
    confirming,
    confirmSelected,
    voidOne,
    allFailed,
  };
}
