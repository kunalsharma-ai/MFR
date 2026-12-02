// Issue #175 ("Points not updating on completing a survey/profile"): the profile % and Quality Score went up, the points
// did not. An older build wrote a 0-point profile reward (PUT /api/v1/rewards after a profile card was finished as a
// survey whose response carried 0 points). That row counted as "paid", so the profile never paid.
//   node --test --test-force-exit tests/profile.zero-reward.issue175.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { start, Models } from "./helpers/harness.mjs";

const H = await start("mfr_issue175");
test.after(() => H.stop());
const { Question, Option, Profile, Response, Reward, Answers } = Models;
for (const n of ["c1", "c2"]) {
    await Question.create({ name: n, label: n, type: "select", category: ["b2c"], origin: H.ORIGIN });
    await Option.create({ question: n, value: "a", label: "A", origin: H.ORIGIN });
}
await Profile.create({ name: "Basic", slug: "basic", category: "b2c", sortOrder: 1, isPrimary: true, points: 50, origin: H.ORIGIN, pages: [["About you", "c1", "c2"]] });

const total = async (token) => Number((await H.call("GET", "/api/v1/me/points", null, token)).json.data.totalPoints) || 0;

test("#175 a 0-point profile reward left by an older build is paid in full, once", async () => {
    const m = await H.member({ category: "b2c" });
    await Reward.create({ user: m.user._id, origin: H.ORIGIN, key: "profile:basic", category: "profile", name: "Basic", points: 0, remarks: "Profile completed: Basic [profile:basic]" });
    const r = await H.call("PATCH", "/api/v1/me/profile?profile=basic", { c1: "a", c2: "a" }, m.token);
    assert.equal(r.json.data.complete, true, r.text);
    assert.equal(r.json.data.earned, 50, r.text);
    assert.equal(await total(m.token), 50);
    const recent = (await H.call("POST", "/api/v1/rewards", {}, m.token)).json.data;
    assert.ok(recent.some((x) => x.category === "profile" && x.points === 50), JSON.stringify(recent));
    await H.call("PATCH", "/api/v1/me/profile?profile=basic", { c1: "a", c2: "a" }, m.token);
    assert.equal(await total(m.token), 50, "paid once");
    assert.equal(await Reward.countDocuments({ user: m.user._id, key: "profile:basic" }), 1);
});

test("#175 a reward an admin switched off stays off", async () => {
    const m = await H.member({ category: "b2c" });
    await Reward.create({ user: m.user._id, origin: H.ORIGIN, key: "profile:basic", category: "profile", name: "Basic", points: 0, isActive: false });
    await H.call("PATCH", "/api/v1/me/profile?profile=basic", { c1: "a", c2: "a" }, m.token);
    assert.equal(await total(m.token), 0);
});

test("#175 PUT /rewards no longer writes a 0-point reward after a 0-point survey response", async () => {
    const m = await H.member({ category: "b2c" });
    await Response.create({ user: m.user._id, origin: H.ORIGIN, status: "complete", points: 0, survey: { slug: "basic", name: "Basic" }, timeline: { start: new Date(), end: new Date() } });
    // answers stored directly, so nothing has settled yet when the old browser call comes in
    await Answers.create(["c1", "c2"].map((q) => ({ user: String(m.user._id), question: q, answer: ["a"], origin: H.ORIGIN })));
    await H.call("PUT", "/api/v1/rewards", { remarks: "Profile completed: Basic [profile:basic]" }, m.token);
    const row = await Reward.findOne({ user: m.user._id, key: "profile:basic" }).lean();
    assert.equal(row?.points, 50, JSON.stringify(row));
    assert.equal(await total(m.token), 50);
});
