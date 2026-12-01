// Issue #146: "Points not updating on completing a Profile". The profile form treated every database question as
// optional (it read `required`, the database stores `isRequired`, default true), so a member could skip questions and
// see the "profile complete" celebration while the server, which needs every required question answered, kept the
// profile below 100 % and never paid it. The save now tells the form whether the profile is complete and which
// questions are still missing (PATCH /api/v1/me/profile?profile=<slug>), and the points follow a real completion.
//   node --test --test-force-exit tests/profile.points.issue146.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { start, Models } from "./helpers/harness.mjs";

const H = await start("mfr_issue146");
test.after(() => H.stop());
const { Question, Profile } = Models;

// an option question needs options in the bank to be answerable (issue #160): each gets one
const q = async (name, type, parent, extra = {}) => {
    const doc = await Question.create({ name, label: name, type, parent, category: ["b2c"], origin: H.ORIGIN, ...extra });
    if (/select|radio/.test(type)) await Models.Option.create({ question: name, value: "opt", label: "Opt", origin: H.ORIGIN });
    return doc;
};

async function points(token) {
    const r = await H.call("GET", "/api/v1/me/points", null, token);
    assert.equal(r.status, 200, r.text);
    return { total: Number(r.json.data.totalPoints) || 0, profile: Number(r.json.data.profilePoints) || 0 };
}

test("#146 a skipped required question keeps the profile unpaid, the save names it, and answering it pays the points", async () => {
    await Promise.all([Question.deleteMany({}), Profile.deleteMany({})]);
    await q("household_size", "select");
    await q("household_income", "select"); // required (isRequired defaults to true)
    await q("household_pets", "multiselect");
    await q("pet_type", "multiselect", "household_pets");
    await q("middlename", "open end single line", undefined, { isRequired: false });
    await Profile.create({ name: "Household", slug: "household", category: "b2c", sortOrder: 1, points: 50, origin: H.ORIGIN,
        pages: [["Home", "middlename", "household_size", "household_income"], ["Pets", "household_pets", "pet_type"]] });
    const m = await H.member({ category: "b2c" });
    const before = await points(m.token);

    // what the form sent when the member pressed Continue past "household_income" (and left the optional one blank)
    let r = await H.call("PATCH", "/api/v1/me/profile?profile=household", {
        household_size: "3", household_pets: ["dog"], pet_type: ["indoor"], respID: "r1",
    }, m.token);
    assert.equal(r.json.status, "success", r.text);
    assert.equal(r.json.data.profile, "household", r.text);
    assert.equal(r.json.data.complete, false, r.text);
    assert.deepEqual(r.json.data.missing, ["household_income"], r.text);
    assert.equal(r.json.data.paid, 0, r.text);
    let now = await points(m.token);
    assert.equal(now.total, before.total, "an incomplete profile pays nothing");

    // the form takes the member back to the missing question; once it is answered the profile is paid at once
    r = await H.call("PATCH", "/api/v1/me/profile?profile=household", { household_income: "50k-75k" }, m.token);
    assert.equal(r.json.status, "success", r.text);
    assert.equal(r.json.data.complete, true, r.text);
    assert.equal(r.json.data.completion, 100, r.text);
    assert.deepEqual(r.json.data.missing, [], r.text);
    assert.equal(r.json.data.paid, 1, r.text);
    now = await points(m.token);
    assert.equal(now.total - before.total, 50, JSON.stringify({ before, now }));

    // saving again never pays twice
    r = await H.call("PATCH", "/api/v1/me/profile?profile=household", { household_size: "4" }, m.token);
    assert.equal(r.json.data.paid, 0, r.text);
    assert.equal((await points(m.token)).total - before.total, 50);
});

test("#146 a follow-up question that applies and is unanswered is listed; one that does not apply is not", async () => {
    await Promise.all([Question.deleteMany({}), Profile.deleteMany({})]);
    await q("education", "select");
    await q("ed_degree", "select", "education");
    await Profile.create({ name: "Educational", slug: "educational", category: "b2c", sortOrder: 1, points: 50, origin: H.ORIGIN,
        pages: [["School", "education", "ed_degree"]] });
    const m = await H.member({ category: "b2c" });

    let r = await H.call("PATCH", "/api/v1/me/profile?profile=educational", { middle: null }, m.token);
    assert.deepEqual(r.json.data.missing, ["education"], r.text); // the parent is not answered, so the child does not apply yet

    r = await H.call("PATCH", "/api/v1/me/profile?profile=educational", { education: "Graduate" }, m.token);
    assert.equal(r.json.data.complete, false, r.text);
    assert.deepEqual(r.json.data.missing, ["ed_degree"], r.text);

    // without ?profile= the reply is as before (other callers are unchanged)
    r = await H.call("PATCH", "/api/v1/me/profile", { ed_degree: "BA" }, m.token);
    assert.equal(r.json.status, "success", r.text);
    assert.equal(r.json.data.complete, undefined, r.text);
    assert.equal(r.json.data.paid, 1, r.text);
});
