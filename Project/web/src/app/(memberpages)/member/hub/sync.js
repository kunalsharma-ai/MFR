"use client";
// Member hub reads, kept in sync with react-api-state (Kunal, 3 Dec 2026).
//
//   first paint  -> the member's last copy from localStorage (no empty dashboard while the API answers)
//   background   -> one request per read, shared by every screen that shows it; the screens re-render once it lands
//   rewards tick -> bumpRewards() (a profile or survey finished) reads them again, once
//
// Each read is one react-api-state store, keyed by member, so two members on one browser never see each other's data.
// Only what the dashboard shows is kept (points, rewards list, survey counts, profile %, engagement cards); anything with
// other people's details (referrals) stays in memory only. Sign-out clears localStorage (Context/member.js) and these
// stores (clearSynced).
//
// The hooks answer in the shape the hub already reads ({ data, isLoading, isError, error, refetch }), so the screens
// did not change. A refresh that fails keeps the last good data on screen; isError is only set when there is nothing to show.
import React from "react";
import { useApiState, clearStoreRegistry } from "react-api-state";

const PREFIX = "mfr:hub:";
const STORE_PREFIX = "react-api-state:"; // the LocalStorageAdapter's own prefix
const fns = new Map(); // store key -> the latest read function (it closes over the current member)
const inflight = new Map(); // store key -> the refresh running now (screens asking together share it)
const lastAt = new Map(); // store key -> when it was last read from the API
const refreshers = new Map(); // store key -> its refresh (for refreshSynced)

// a storage adapter that keeps nothing between page loads (for reads with other people's details)
const memoryStore = { load: async () => null, save: async () => {}, clear: async () => {} };

// react-api-state keeps collections: each read is stored as one row { _id: "v", value }
const adapterFor = (key) => ({
  list: async () => {
    const fn = fns.get(key);
    if (!fn) return [];
    const value = await fn();
    lastAt.set(key, Date.now());
    return [{ _id: "v", value }];
  },
  create: async () => { throw new Error("read only"); },
  update: async () => { throw new Error("read only"); },
  delete: async () => { throw new Error("read only"); },
});

/**
 * useSynced(name, read, { enabled, staleTime, persist, select, deps })
 *   name      - what is read, e.g. "points" or "engage:/summary" (the member id is added here)
 *   read      - async () => value (plain JSON: it is stored as text; turn dates back into Date in select)
 *   deps      - values that change what is read (the rewards tick, a category): a change reads it again
 */
export function useSynced(name, read, { memberId, enabled = true, staleTime = 30_000, persist = true, select, deps = [] } = {}) {
  const server = typeof window === "undefined";
  const on = !server && enabled && Boolean(memberId);
  const key = on ? `${PREFIX}${memberId}:${name}` : `${PREFIX}off`;
  if (on) fns.set(key, read);
  const state = useApiState({
    storageKey: key,
    api: adapterFor(key),
    autoRefresh: false, // reads are started below, once per stale period, not by every store that is created
    autoSync: false, // nothing is ever written through these stores
    ...(on && persist ? {} : { storage: memoryStore }),
  });

  const refresh = React.useCallback(() => {
    if (!on) return Promise.resolve();
    if (inflight.has(key)) return inflight.get(key);
    const p = state.refresh().finally(() => inflight.delete(key));
    inflight.set(key, p);
    return p;
  }, [on, key, state.refresh]); // eslint-disable-line react-hooks/exhaustive-deps
  if (on) refreshers.set(key, refresh);

  // read from the API when this screen opens and the copy is older than staleTime, and again when deps change
  const depKey = JSON.stringify(deps);
  const seenDeps = React.useRef(null);
  React.useEffect(() => {
    if (!on) return;
    const changed = seenDeps.current !== null && seenDeps.current !== depKey;
    seenDeps.current = depKey;
    if (changed || Date.now() - (lastAt.get(key) || 0) > staleTime) refresh();
  }, [on, key, depKey, staleTime, refresh]);

  const raw = on ? state.data?.[0]?.value : undefined;
  const data = React.useMemo(() => (raw === undefined ? undefined : select ? select(raw) : raw), [raw]); // eslint-disable-line react-hooks/exhaustive-deps
  const has = data !== undefined;
  return {
    data,
    // the first visit with nothing stored, or the member not known yet: the screens show their loading state
    isLoading: enabled && !has && !state.error && (!on || state.loading || !lastAt.has(key) || inflight.has(key)),
    isFetching: state.loading,
    isError: Boolean(state.error) && !has,
    error: state.error,
    refetch: refresh,
  };
}

/** Read again every store whose name starts with `name` (after a change was saved), for every screen showing it. */
export function refreshSynced(name = "") {
  for (const [key, refresh] of refreshers) {
    const own = key.slice(key.indexOf(":", PREFIX.length) + 1); // the name without "mfr:hub:<member>:"
    if (own.startsWith(name)) refresh();
  }
}

/** Sign-out: forget every member's stored copy and the stores themselves. */
export function clearSynced() {
  fns.clear();
  refreshers.clear();
  inflight.clear();
  lastAt.clear();
  clearStoreRegistry();
  if (typeof window === "undefined") return;
  try {
    for (let i = window.localStorage.length - 1; i >= 0; i -= 1) {
      const k = window.localStorage.key(i);
      if (k && k.startsWith(`${STORE_PREFIX}${PREFIX}`)) window.localStorage.removeItem(k);
    }
  } catch { /* storage blocked */ }
}
