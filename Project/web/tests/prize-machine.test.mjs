// Issue #152: the claw arcade (Prize Machine) did not update after a profile was completed.
// The machine looked for newly completed profiles only once, when it first showed. The Profiles and Rewards pages draw
// it with the data they already hold and read /api/v1/me/points again in the background (where the profile is paid),
// so the completed profile arrived after the machine was on screen and its capsule never dropped.
// These tests cover rules.js watchPending, which the machine now uses to deliver capsules whenever the data changes.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";

const mem = new Map();
globalThis.localStorage = {
  getItem: (k) => (mem.has(k) ? mem.get(k) : null),
  setItem: (k, v) => mem.set(k, String(v)),
  removeItem: (k) => mem.delete(k),
};

const rules = await import("../src/app/(memberpages)/member/(member pages)/profiles/ps/rules.js");
const { setRewardData, watchPending, pendingKeys, markSeen, isDone, catProfiles } = rules;

const PROFILES = [{ slug: "basic", status: 100 }, { slug: "education", status: 40 }, { slug: "professional", status: 0 }];
const points = (...slugs) => ({ profileRewards: slugs.map((profile) => ({ profile, points: 50 })), profilePoints: slugs.length * 50, pointsPerProfile: 50 });
const tick = () => new Promise((r) => setTimeout(r, 0));

beforeEach(() => mem.clear());

test("first load: profiles already complete are not dispensed again", async () => {
  setRewardData({ uid: "u1", cat: "b2c", profiles: PROFILES, points: points("basic") });
  assert.deepEqual(pendingKeys("b2c"), []);
  const calls = [];
  const stop = watchPending("b2c", async (keys) => { calls.push(keys); });
  await stop.ready;
  assert.deepEqual(calls, []);
  stop();
});

test("a profile completed after the machine is on screen dispenses its capsule (issue #152)", async () => {
  setRewardData({ uid: "u2", cat: "b2c", profiles: PROFILES, points: points("basic") }); // the data the page already had
  const calls = [];
  const stop = watchPending("b2c", async (keys) => { calls.push(keys); keys.forEach(markSeen); });
  await stop.ready;
  assert.equal(calls.length, 0);
  // the background read of /me/points comes back: Education was completed and paid
  setRewardData({ uid: "u2", cat: "b2c", profiles: PROFILES.map((p) => (p.slug === "education" ? { ...p, status: 100 } : p)), points: points("basic", "education") });
  await tick(); await tick();
  assert.deepEqual(calls, [["b2c:education"]]);
  assert.ok(isDone(catProfiles().find((p) => p.s === "education")));
  assert.deepEqual(pendingKeys("b2c"), []);
  // the same data read again does not dispense it a second time
  setRewardData({ uid: "u2", cat: "b2c", profiles: PROFILES, points: points("basic", "education") });
  await tick(); await tick();
  assert.equal(calls.length, 1);
  stop();
});

test("a profile completed while a delivery runs is delivered right after it", async () => {
  setRewardData({ uid: "u3", cat: "b2c", profiles: PROFILES, points: points() });
  setRewardData({ uid: "u3", cat: "b2c", profiles: PROFILES, points: points("basic") }); // basic is new for this member
  let release;
  const calls = [];
  const stop = watchPending("b2c", async (keys) => {
    calls.push(keys);
    if (calls.length === 1) await new Promise((r) => { release = r; }); // the claw is still moving
    keys.forEach(markSeen);
  });
  await tick();
  assert.deepEqual(calls, [["b2c:basic"]]);
  setRewardData({ uid: "u3", cat: "b2c", profiles: PROFILES, points: points("basic", "professional") });
  await tick();
  assert.equal(calls.length, 1, "one delivery at a time");
  release();
  await stop.ready;
  assert.deepEqual(calls, [["b2c:basic"], ["b2c:professional"]]);
  stop();
});

test("after the machine is gone, nothing is delivered", async () => {
  setRewardData({ uid: "u4", cat: "b2c", profiles: PROFILES, points: points("basic") });
  const calls = [];
  const stop = watchPending("b2c", async (keys) => { calls.push(keys); });
  await stop.ready;
  stop();
  setRewardData({ uid: "u4", cat: "b2c", profiles: PROFILES, points: points("basic", "education") });
  await tick();
  assert.deepEqual(calls, []);
});

test("#184 the machine shows the whole balance (polls, challenges, referrals), the capsules stay profile payments", () => {
  setRewardData({ uid: "u9", cat: "b2c", profiles: PROFILES, points: { ...points("basic"), totalPoints: 1755 } });
  assert.equal(rules.totalPoints(), 1755);
  assert.equal(rules.paidPoints(), 1755, "basic was already collected, so nothing is held back for its capsule");
  assert.ok(isDone({ s: "basic" }) && !isDone({ s: "education" }));
  setRewardData({ uid: "u9", cat: "b2c", profiles: PROFILES, points: points("basic") }); // an older API without totalPoints
  assert.equal(rules.totalPoints(), 50);
});
