// Profile points not credited while the Quality Score goes up (Kunal, 3 Dec 2026). The brands share one database; an
// extra unique index on Reward (here { user: 1 }) refused the profile payment with a duplicate key, which the code took
// for "paid by a parallel request". Now the member's profile-status says so and the start-up check names the index.
//   node --test --test-force-exit tests/profile.reward-index.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { start, Models } from "./helpers/harness.mjs";
import { checkRewardIndexes } from "../app/utils/deployChecks.js";

const H = await start("mfr_reward_index");
test.after(() => H.stop());
const { Question, Option, Profile, Reward } = Models;
for (const n of ["r1", "r2"]) {
    await Question.create({ name: n, label: n, type: "select", category: ["b2b"], origin: H.ORIGIN });
    await Option.create({ question: n, value: "a", label: "A", origin: H.ORIGIN });
}
await Profile.create({ name: "Basic", slug: "basic", category: "b2b", sortOrder: 1, isPrimary: true, points: 50, origin: H.ORIGIN, pages: [["About you", "r1", "r2"]] });
await Reward.init();

test("the start-up check passes with only the declared indexes", async () => {
    assert.deepEqual(await checkRewardIndexes(Reward), []);
});

test("an extra unique index on Reward is reported, and profile-status says why the profile is unpaid", async () => {
    await Reward.collection.createIndex({ user: 1 }, { unique: true, name: "user_1" });
    try {
        assert.deepEqual(await checkRewardIndexes(Reward), ["user_1"]);
        const m = await H.member({ category: "b2b" });
        await Reward.create({ user: m.user._id, origin: H.ORIGIN, key: "streak:1", category: "streak", name: "Streak", points: 10 });
        const r = await H.call("PATCH", "/api/v1/me/profile?profile=basic", { r1: "a", r2: "a" }, m.token);
        assert.equal(r.json.data.complete, true, r.text);
        const rows = (await H.call("GET", "/api/v1/me/profile-status", null, m.token)).json.data;
        const basic = rows.find((x) => x.slug === "basic");
        assert.equal(basic.completion, 100);
        assert.match(basic.paid, /refused by the database.*"user":1/, JSON.stringify(basic));
    } finally {
        await Reward.collection.dropIndex("user_1");
    }
});

test("without the extra index the same profile is paid", async () => {
    const m = await H.member({ category: "b2b" });
    await Reward.create({ user: m.user._id, origin: H.ORIGIN, key: "streak:1", category: "streak", name: "Streak", points: 10 });
    const r = await H.call("PATCH", "/api/v1/me/profile?profile=basic", { r1: "a", r2: "a" }, m.token);
    assert.equal(r.json.data.earned, 60, r.text);
    const basic = (await H.call("GET", "/api/v1/me/profile-status", null, m.token)).json.data.find((x) => x.slug === "basic");
    assert.equal(basic.paid, "profile");
});

test("the clean-up job drops a stray unique index (dry run first), keeps the declared ones, and runs again safely", async () => {
    const { run } = await import("../app/jobs/drop-stray-unique-indexes.js");
    await Reward.deleteMany({}); // the earlier tests left rewards that this index would refuse
    await Reward.collection.createIndex({ user: 1, "reference.id": 1 }, { unique: true, name: "user_1_reference.id_1" });
    const dry = await run({ dryRun: true, only: ["reward"] });
    assert.deepEqual(dry.map((r) => [r.index, r.dropped]), [["user_1_reference.id_1", false]]);
    assert.ok((await Reward.collection.indexes()).some((i) => i.name === "user_1_reference.id_1"), "dry run drops nothing");
    const real = await run({ only: ["Reward"] });
    assert.deepEqual(real.map((r) => [r.index, r.dropped]), [["user_1_reference.id_1", true]]);
    const names = (await Reward.collection.indexes()).map((i) => i.name);
    assert.ok(!names.includes("user_1_reference.id_1"));
    assert.ok(names.includes("user_1_key_1_origin_1"), "the declared unique index stays");
    assert.deepEqual(await run({ only: ["reward"] }), [], "nothing left the second time");
    assert.deepEqual(await checkRewardIndexes(Reward), []);
});

test("across every collection the job finds nothing to drop on a database built from the code", async () => {
    const { run } = await import("../app/jobs/drop-stray-unique-indexes.js");
    await Promise.all(Object.values(Models).filter((M) => M?.init).map((M) => M.init().catch(() => {})));
    assert.deepEqual(await run({ dryRun: true }), []);
});
