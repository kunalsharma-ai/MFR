// Issue #150: survey and profile completions must reach the points records once each, and show in the same places:
// survey history (POST /api/v1/response), Recent rewards (POST /api/v1/rewards) and the points ledger
// (GET /api/v1/engagement/ledger). Completed profiles, primary ones included, are listed in survey history.
//   node --test --test-force-exit tests/points.sync.issue150.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { start, Models } from "./helpers/harness.mjs";

const H = await start("mfr_issue150");
test.after(() => H.stop());
const { Question, Profile, Survey, Reward } = Models;
const q = (name, type, extra = {}) => Question.create({ name, label: name, type, category: ["b2c"], origin: H.ORIGIN, ...extra });

test("#150 a completed survey and completed profiles are in survey history, Recent rewards and the ledger, once each", async () => {
    await q("edu", "select"); await q("pets", "select"); await q("sq1", "select");
    await Profile.create({ name: "Educational", slug: "educational", category: "b2c", sortOrder: 1, isPrimary: true, origin: H.ORIGIN, pages: [["S", "edu"]] });
    await Profile.create({ name: "Pets", slug: "pets-profile", category: "b2c", sortOrder: 2, origin: H.ORIGIN, pages: [["P", "pets"]] });
    await Survey.create({ name: "Brand study", slug: "brand-study", category: "b2c", source: "internal", points: 120, loi: 5, origin: H.ORIGIN, pages: [["A", "sq1"]], status: "live" });
    const m = await H.member({ category: "b2c" });

    let r = await H.call("PATCH", "/api/v1/me/profile?profile=educational", { edu: "x" }, m.token);
    assert.equal(r.json.data.paid, 1, r.text);
    r = await H.call("PATCH", "/api/v1/me/profile?profile=pets-profile", { pets: "dog" }, m.token);
    assert.equal(r.json.data.paid, 1, r.text);
    r = await H.call("PUT", "/api/v1/me/survey", { slug: "brand-study" }, m.token);
    assert.equal(r.json.status, "success", r.text);
    r = await H.call("PATCH", "/api/v1/me/survey", { respID: r.json.data.respID, sq1: "a" }, m.token);
    assert.equal(r.json.status, "success", r.text);
    // saving a completed profile again pays nothing more
    r = await H.call("PATCH", "/api/v1/me/profile?profile=educational", { edu: "y" }, m.token);
    assert.equal(r.json.data.paid, 0, r.text);

    const want = [["brand-study", 120], ["educational", 50], ["pets-profile", 50]];
    const sorted = (rows) => rows.sort((a, b) => a[0].localeCompare(b[0]));

    r = await H.call("POST", "/api/v1/rewards", {}, m.token);
    assert.deepEqual(sorted(r.json.data.map((x) => [x.slug, x.points])), want, "Recent rewards");

    r = await H.call("GET", "/api/v1/engagement/ledger", null, m.token);
    const items = r.json.data.items || r.json.data;
    assert.deepEqual(items.map((x) => [x.type, x.points, String(x.name).toLowerCase()]).sort((a, b) => String(a[2]).localeCompare(String(b[2]))),
        [["survey", 120, "brand study"], ["profile", 50, "educational"], ["profile", 50, "pets"]], "Points ledger");

    r = await H.call("POST", "/api/v1/response", {}, m.token);
    assert.deepEqual(sorted(r.json.data.map((x) => [x.survey.slug, x.points])), want, "Survey history");
    const edu = r.json.data.find((x) => x.survey.slug === "educational");
    assert.equal(edu.source, "profile"); assert.equal(edu.primary, true); assert.equal(edu.status, "complete");
    assert.equal(r.json.data.find((x) => x.survey.slug === "pets-profile").primary, false);

    r = await H.call("GET", "/api/v1/engagement/summary", null, m.token);
    assert.equal(r.json.data.balances.earned, 220, r.text);
    assert.equal(await Reward.countDocuments({ user: m.user._id, category: "profile" }), 2);
});

test("#150 a profile completed without a settle (answers saved elsewhere) is paid when survey history is read", async () => {
    await q("hobby", "select");
    await Profile.create({ name: "Hobbies", slug: "hobbies", category: "b2c", sortOrder: 3, origin: H.ORIGIN, pages: [["H", "hobby"]] });
    const m = await H.member({ category: "b2c" });
    await Models.Answers.create({ user: m.user._id, question: "hobby", answer: "chess", origin: H.ORIGIN });
    const r = await H.call("POST", "/api/v1/response", {}, m.token);
    assert.ok(r.json.data.some((x) => x.survey.slug === "hobbies" && x.status === "complete"), r.text);
    assert.equal(await Reward.countDocuments({ user: m.user._id, key: "profile:hobbies" }), 1);
});
