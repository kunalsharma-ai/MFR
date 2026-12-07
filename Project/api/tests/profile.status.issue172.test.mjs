// Issue #172 ("Data still not updating on completing a profile"):
//   - GET /api/v1/me/profile-status says, per profile, how complete the server counts it, what it still waits for and
//     whether it was paid, so a stuck case can be explained from the member's own account
//   - a completed survey response with 0 points for the same slug no longer leaves the profile unpaid and hidden
//   - GET /api/v1/version lists the fixes the running build carries
//   node --test --test-force-exit tests/profile.status.issue172.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { start, Models } from "./helpers/harness.mjs";

const H = await start("mfr_issue172");
test.after(() => H.stop());
const { Question, Option, Profile, Response } = Models;
const sel = async (name, category = "b2c") => {
    await Question.create({ name, label: name, type: "select", category: [category], origin: H.ORIGIN });
    await Option.create({ question: name, value: "a", label: "A", origin: H.ORIGIN });
};
for (const n of ["c1", "c2", "p1"]) await sel(n, n === "p1" ? "b2b" : "b2c");
await Profile.create({ name: "Basic", slug: "basic", category: "b2c", sortOrder: 1, isPrimary: true, points: 50, origin: H.ORIGIN, pages: [["About you", "c1", "c2"]] });
await Profile.create({ name: "Basic", slug: "basic", category: "b2b", sortOrder: 1, isPrimary: true, points: 60, origin: H.ORIGIN, pages: [["About you", "p1"]] });

test("#172 /version lists the live fixes", async () => {
    const r = await H.call("GET", "/api/v1/version");
    assert.ok(r.json.data.fixes.includes("profile-segment-165"), r.text);
});

test("#172 profile-status explains an unfinished and then a paid profile", async () => {
    const m = await H.member({ category: "b2c" });
    await H.call("PATCH", "/api/v1/me/profile?profile=basic", { c1: "a" }, m.token);
    let r = await H.call("GET", "/api/v1/me/profile-status", null, m.token);
    assert.equal(r.json.status, "success", r.text);
    assert.equal(r.json.data.length, 1, "only the member's own segment");
    assert.deepEqual([r.json.data[0].slug, r.json.data[0].completion, r.json.data[0].missing, r.json.data[0].paid], ["basic", 50, ["c2"], "no"]);
    await H.call("PATCH", "/api/v1/me/profile?profile=basic", { c2: "a" }, m.token);
    r = await H.call("GET", "/api/v1/me/profile-status", null, m.token);
    assert.deepEqual([r.json.data[0].completion, r.json.data[0].paid, r.json.data[0].points], [100, "profile", 50]);
});

test("#172 a 0-point survey response with the profile's slug does not keep the profile unpaid", async () => {
    const m = await H.member({ category: "b2c" });
    await Response.create({ user: m.user._id, origin: H.ORIGIN, status: "complete", points: 0, survey: { slug: "basic", name: "Basic" }, timeline: { start: new Date(), end: new Date() } });
    const r = await H.call("PATCH", "/api/v1/me/profile?profile=basic", { c1: "a", c2: "a" }, m.token);
    assert.equal(r.json.data.complete, true, r.text);
    assert.equal(r.json.data.paid, 1);
    assert.equal(r.json.data.earned, 50);
    const pts = (await H.call("GET", "/api/v1/me/points", null, m.token)).json.data;
    assert.equal(Number(pts.totalPoints), 50);
    const recent = (await H.call("POST", "/api/v1/rewards", {}, m.token)).json.data;
    assert.ok(recent.some((x) => x.category === "profile" && x.points === 50), JSON.stringify(recent));
});
