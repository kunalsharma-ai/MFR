export let POINTS_PER_PROFILE = 50; // what the API says (pointsPerProfile in GET /api/v1/me/points) replaces this
export const POINTS_PER_USD = 1000;
/** Arcade ranks, at this share of a category's profiles collected. */
export const RANK_SHARE = [0, 0.2, 0.45, 0.7, 1];
export const RANK_KEYS = ['rw.rank0', 'rw.rank1', 'rw.rank2', 'rw.rank3', 'rw.rank4'];

const subs = new Set();
let ver = 0;
export const subscribeRewards = (f) => (subs.add(f), () => subs.delete(f));
export const rewardsVersion = () => ver;
export function emitRewards() { ver++; subs.forEach((f) => f()); }

let D = { uid: 'anon', profiles: [], rewarded: new Set(), total: 0, profilePts: 0, ptsOf: {} };
const key = (p) => p.c + ':' + p.s;
export const pKey = key;
const store = {
  get(name) { try { return JSON.parse(localStorage.getItem(name)); } catch { return null; } },
  set(name, v) { try { localStorage.setItem(name, JSON.stringify(v)); } catch { /* storage blocked */ } },
};
const sname = (n) => `mfr:rw:${D.uid}:${n}`;
const list = (n) => store.get(sname(n)) || [];
function add(n, k) { const l = list(n); if (l.includes(k)) return; store.set(sname(n), [...l, k]); emitRewards(); }


// pointsOf: { slug: points } for the profiles that pay something else than POINTS_PER_PROFILE (a profile completed as a survey pays the points of its card)
export function setRewardData({ uid, cat, profiles, completed, points, pointsOf = {} }) {
  const list = profiles || []; // the profiles listed on the page = the capsules in the machine
  if (points && Number(points.pointsPerProfile) > 0) POINTS_PER_PROFILE = Number(points.pointsPerProfile);
  // the rewards the database holds; without them: every completed profile (also one that is not listed right now)
  const fromDb = points && Array.isArray(points.profileRewards) ? points.profileRewards.map((r) => r.profile) : null;
  const rewarded = new Set(fromDb || (completed || list).filter((p) => Number(p.status) >= 100).map((p) => p.slug));
  const worth = (s) => Number(pointsOf[s]) || POINTS_PER_PROFILE;
  const pts = fromDb && Number.isFinite(Number(points.profilePoints)) ? Number(points.profilePoints) : [...rewarded].reduce((n, s) => n + worth(s), 0);
  // Issue #184: the machine's REWARD POINTS and the completion pop-up show the member's whole balance (surveys, daily
  // polls, challenges, referrals, streaks...), as the header does, not only the profile payments. The capsules still
  // come from the profile payments.
  const all = points && Number.isFinite(Number(points.totalPoints)) ? Math.max(Number(points.totalPoints), 0) : pts;
  D = { uid: uid || 'anon', profiles: list.map((p) => ({ c: cat, s: p.slug, q: 0 })), rewarded, total: all, profilePts: pts, ptsOf: pointsOf };
  if (list.length) {
    const keys = [...rewarded].map((s) => cat + ':' + s);
    for (const n of ['seen', 'paid']) if (store.get(sname(n)) == null) store.set(sname(n), keys);
  }
  emitRewards();
}
export const catProfiles = () => D.profiles;
export const isDone = (p) => D.rewarded.has(p.s);
export const doneKeys = () => D.profiles.filter(isDone).map(key);
export const totalPoints = () => D.total;
export const isSeen = (k) => list('seen').includes(k);
export const isPaid = (k) => list('paid').includes(k);
export const markPaid = (k) => add('paid', k);
export const markSeen = (k) => { add('paid', k); add('seen', k); };
/** completed profiles whose capsule has not been dispensed on the hub yet */
export const pendingKeys = () => D.profiles.filter((p) => isDone(p) && !isSeen(key(p))).map(key);

/**
 * Issue #152: the machine must also react when the reward data changes after it is on screen. The Profiles and Rewards
 * pages draw it with the data they already hold and read /api/v1/me/points again in the background (that call is where a
 * completed profile is paid), so a profile completed a moment ago often becomes "done" only after the machine mounted.
 * watchPending(cat, deliver) calls deliver(keys, stopped) with the completed profiles whose capsule was not dispensed yet:
 * now, and again every time setRewardData / markSeen change the data. One delivery runs at a time; a change that arrives
 * while one runs is checked again when it ends. Returns the function that stops watching (the machine unmounts).
 */
export function watchPending(cat, deliver) {
  let running = false, again = false, stopped = false;
  const isStopped = () => stopped;
  async function check() {
    if (stopped) return;
    if (running) { again = true; return; }
    const keys = pendingKeys(cat);
    if (!keys.length) return;
    running = true; again = false;
    try { await deliver(keys, isStopped); } catch { /* an animation failed: the next change checks again */ }
    running = false;
    if (again && !stopped) { again = false; await check(); }
  }
  const unsubscribe = subscribeRewards(() => { check(); });
  const first = check();
  const stop = () => { stopped = true; unsubscribe(); };
  stop.ready = first; // for tests: resolves when the first delivery ended
  return stop;
}

export const pointsFor = (slug) => Number(D.ptsOf[slug]) || POINTS_PER_PROFILE;
export const paidPoints = () => Math.max(0, D.total - D.profiles.filter((p) => isDone(p) && !isPaid(key(p))).reduce((n, p) => n + pointsFor(p.s), 0));

const usdF = new Map();
/** 1200 -> "$1.20" */
export function fmtUsd(points, lang = 'en') {
  let f = usdF.get(lang);
  if (!f) { try { f = new Intl.NumberFormat(lang, { style: 'currency', currency: 'USD', minimumFractionDigits: 2 }); } catch { f = new Intl.NumberFormat('en', { style: 'currency', currency: 'USD' }); } usdF.set(lang, f); }
  return f.format(points / POINTS_PER_USD);
}
export function rankOf(n, total) {
  const steps = RANK_SHARE.map((f) => Math.ceil(total * f));
  let i = 0;
  steps.forEach((v, k) => { if (n >= v) i = k; });
  return { i, steps, next: i < 4 ? steps[i + 1] : null };
}
