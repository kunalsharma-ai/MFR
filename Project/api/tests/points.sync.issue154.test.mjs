// Issue #154: a completed profile or survey must reach the same records everywhere, once: Reward points (GET /me/points),
// Recent rewards (POST /api/v1/rewards), Activity / survey history (POST /api/v1/response), the points ledger
// (GET /api/v1/engagement/summary) and the Prize Machine (profileRewards in /me/points). The save itself settles the
// completion (points + Quality Score) and answers with the new totals, so the browser never pays or settles on its own.
//   node --test --test-force-exit tests/points.sync.issue154.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { start, Models } from "./helpers/harness.mjs";

const H = await start("mfr_issue154");
test.after(() => H.stop());
const { Question, Profile, Survey, Reward, Response, User, QualityEvent } = Models;
// the survey tests run first: once a profile exists, the About You lock (correctly) keeps surveys shut until it is done
const q = (name) => Question.create({ name, label: name, type: "select", category: ["b2c"], origin: H.ORIGIN });

// what each screen shows for this member
async function screens(token) {
    const pts = (await H.call("GET", "/api/v1/me/points", null, token)).json.data;
    const recent = (await H.call("POST", "/api/v1/rewards", {}, token)).json.data;
    const history = (await H.call("POST", "/api/v1/response", {}, token)).json.data;
    const summary = (await H.call("GET", "/api/v1/engagement/summary", null, token)).json.data;
    return { pts, recent, history, summary };
}

test("#154 finishing a survey settles its Quality Score in the save, once, and answers with the totals", async () => {
    await q("s154");
    await Survey.create({ name: "Snack study", slug: "snack-study", category: "b2c", source: "internal", points: 80, loi: 5, origin: H.ORIGIN, pages: [["A", "s154"]], status: "live" });
    const m = await H.member({ category: "b2c" });
    let r = await H.call("PUT", "/api/v1/me/survey", { slug: "snack-study" }, m.token);
    assert.equal(r.json.status, "success", r.text);
    const respID = r.json.data.respID;
    r = await H.call("PATCH", "/api/v1/me/survey", { respID, s154: "chips" }, m.token);
    assert.equal(r.json.status, "success", r.text);
    assert.equal(r.json.data.status, "complete");
    assert.equal(r.json.data.points, 80);
    assert.equal(r.json.data.quality, 1, "Quality Score settled when the survey is saved, not on a later read");
    assert.equal(r.json.data.earned, 80);
    const end = (await Response.findById(respID).lean()).timeline.end;

    // saving again (a double click, a retry) changes nothing
    r = await H.call("PATCH", "/api/v1/me/survey", { respID, s154: "nuts" }, m.token);
    assert.equal(r.json.data.quality, 0); assert.equal(r.json.data.earned, 80);
    assert.equal(String((await Response.findById(respID).lean()).timeline.end), String(end));

    const s = await screens(m.token);
    assert.deepEqual(s.recent.map((x) => [x.slug, x.points]), [["snack-study", 80]]);
    assert.deepEqual(s.history.map((x) => [x.survey.slug, x.status, x.points]), [["snack-study", "complete", 80]]);
    assert.equal(s.summary.balances.earned, 80);
});

test("#154 a survey finished on the survey tool (status page) settles its Quality Score too", async () => {
    await Survey.create({ name: "Tool study", slug: "tool-study", category: "b2c", source: "internal", points: 30, loi: 5, origin: H.ORIGIN, pages: [["A", "s154"]], status: "live" });
    const m = await H.member({ category: "b2c" });
    const r0 = await H.call("PUT", "/api/v1/me/survey", { slug: "tool-study" }, m.token);
    const r = await H.call("PATCH", "/api/v1/survey/response", { sid: String(r0.json.data.respID), status: "complete" }, m.token);
    assert.equal(r.json.data.status, "complete", r.text);
    assert.equal(await QualityEvent.countDocuments({ user: m.user._id, rule: "survey_complete" }), 1);
});

test("#154 finishing a profile settles it in the save and every screen shows it once", async () => {
    await q("car");
    await Profile.create({ name: "Automotive", slug: "automotive", category: "b2c", sortOrder: 5, origin: H.ORIGIN, pages: [["A", "car"]] });
    const m = await H.member({ category: "b2c" });
    const before = (await User.findById(m.user._id).lean()).qualityScore ?? 100;

    const r = await H.call("PATCH", "/api/v1/me/profile?profile=automotive", { car: "suv" }, m.token);
    assert.equal(r.json.data.complete, true, r.text);
    assert.equal(r.json.data.paid, 1, r.text);
    assert.equal(r.json.data.quality, 1, r.text);
    assert.equal(r.json.data.earned, 50, "the save answers with the new total");
    assert.equal(r.json.data.qualityScore, before + 1);

    const s = await screens(m.token);
    assert.equal(s.pts.earned ?? s.pts.totalPoints ?? s.pts.total, 50, JSON.stringify(s.pts));
    assert.deepEqual(s.pts.profileRewards, [{ profile: "automotive", points: 50 }], "Prize Machine");
    assert.deepEqual(s.recent.map((x) => [x.slug, x.points]), [["automotive", 50]], "Recent rewards");
    assert.deepEqual(s.history.filter((x) => x.status === "complete").map((x) => [x.survey.slug, x.points]), [["automotive", 50]], "Activity");
    assert.equal(s.summary.balances.earned, 50, "points ledger");

    // the old browser payment path and a second save pay nothing more
    await H.call("PUT", "/api/v1/rewards", { remarks: "Profile completed: Automotive [profile:automotive]" }, m.token);
    await H.call("POST", "/api/v1/me/quality/settle", {}, m.token);
    const again = await H.call("PATCH", "/api/v1/me/profile?profile=automotive", { car: "sedan" }, m.token);
    assert.equal(again.json.data.paid, 0); assert.equal(again.json.data.quality, 0);
    assert.equal(await Reward.countDocuments({ user: m.user._id, key: "profile:automotive" }), 1);
    assert.equal(await QualityEvent.countDocuments({ user: m.user._id }), 1);
    assert.equal((await User.findById(m.user._id).lean()).qualityScore, before + 1);
});

test("#154 an unfinished response with a profile's slug no longer hides the completed profile from Activity", async () => {
    await q("travel");
    await Profile.create({ name: "Travel", slug: "travel", category: "b2c", sortOrder: 6, origin: H.ORIGIN, pages: [["T", "travel"]] });
    const m = await H.member({ category: "b2c" });
    await Response.create({ user: m.user._id, survey: { name: "Travel", slug: "travel" }, status: "dropout", points: 50, origin: H.ORIGIN, timeline: { start: new Date() } });
    const r = await H.call("PATCH", "/api/v1/me/profile?profile=travel", { travel: "beach" }, m.token);
    assert.equal(r.json.data.paid, 1, r.text);

    const s = await screens(m.token);
    assert.deepEqual(s.recent.map((x) => [x.slug, x.points]), [["travel", 50]], "Recent rewards");
    assert.deepEqual(s.history.map((x) => [x.survey.slug, x.status, x.points]), [["travel", "complete", 50]], "Activity lists the completion, not the dropped start");
    assert.equal(s.summary.balances.earned, 50);
});
