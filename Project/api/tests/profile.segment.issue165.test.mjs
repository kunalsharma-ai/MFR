// Issue #165 ("Issue 156 and 162 not fixed yet"): profiles still did not complete after every question was answered,
// so their points were never added. turn2opinion counts a profile the way its member sees it; MFR now does the same:
//   - only the profiles of the member's own segment (Consumer and Professional both have a "basic" profile; their
//     questions were counted together, so neither could reach 100 %)
//   - only the questions the member can be asked: active, not deleted, one copy per name (the member's segment first)
//   - a page's first entry is its title, not a question; names are trimmed and in lower case
//   - follow-up questions the form hid are not capped by the "half of the profile" guard
//   node --test --test-force-exit tests/profile.segment.issue165.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { start, Models } from "./helpers/harness.mjs";

const H = await start("mfr_issue165");
test.after(() => H.stop());
const { Question, Option, Profile, Reward } = Models;
const sel = async (name, category = ["b2c"], extra = {}) => {
    await Question.create({ name, label: name, type: "select", category, origin: H.ORIGIN, ...extra });
    if (!(await Option.exists({ question: name, origin: H.ORIGIN }))) await Option.create({ question: name, value: "a", label: "A", origin: H.ORIGIN });
};
const save = (token, slug, body) => H.call("PATCH", `/api/v1/me/profile?profile=${slug}`, body, token);
// Basic and Hobbies are this test's About You profiles: done first, then Travel opens
const aboutYouDone = async (token) => {
    await save(token, "basic", { c1: "a", c2: "a", c3: "a" });
    await save(token, "hobbies", { d1: "a", d2: "a" });
};
const list = async (token) => {
    const r = await H.call("POST", "/api/v1/profile", {}, token);
    return Object.fromEntries((r.json.data || []).map((p) => [p.slug, p.status]));
};

// Consumer and Professional "basic" share the slug, with different questions
for (const n of ["c1", "c2", "c3"]) await sel(n, ["b2c"]);
for (const n of ["p1", "p2", "p3", "p4"]) await sel(n, ["b2b"]);
await Profile.create({ name: "Basic", slug: "basic", category: "b2c", sortOrder: 1, isPrimary: true, origin: H.ORIGIN, pages: [["About you", "c1", "c2", "c3"]] });
await Profile.create({ name: "Basic", slug: "basic", category: "b2b", sortOrder: 1, isPrimary: true, origin: H.ORIGIN, pages: [["About you", "p1", "p2", "p3", "p4"]] });

// a profile with a deleted question, a switched-off question, a page title that is also a question name, a name
// written with capitals and spaces, and the same name saved twice (other segment first)
await sel("d1"); await sel("d2");
await sel("gone", ["b2c"], { isDeleted: true });
await sel("off", ["b2c"], { isActive: false });
await sel("twice", ["b2b"], { isRequired: true });
await sel("twice", ["b2c"], { isRequired: false });
await sel("hobby");
await Profile.create({
    name: "Hobbies", slug: "hobbies", category: "b2c", sortOrder: 2, isPrimary: true, origin: H.ORIGIN,
    pages: [["hobby", "d1", " D2 ", "gone", "off", "twice"]],
});

// a profile whose follow-up questions outnumber its own: the form hides most of them for this member's answers
await sel("top1"); await sel("top2");
for (let i = 1; i <= 6; i++) await sel(`fu${i}`, ["b2c"], { parent: i <= 3 ? "top1" : "top2" });
await Profile.create({
    name: "Travel", slug: "travel", category: "b2c", sortOrder: 3, origin: H.ORIGIN,
    pages: [["Trips", "top1", "fu1", "fu2", "fu3"], ["More", "top2", "fu4", "fu5", "fu6"]],
});

test("#165 a Consumer's Basic counts only the Consumer Basic questions, completes and is paid once", async () => {
    const m = await H.member({ category: "b2c" });
    const r = await save(m.token, "basic", { c1: "a", c2: "a", c3: "a" });
    assert.equal(r.json.status, "success", r.text);
    assert.equal(r.json.data.complete, true, r.text);
    assert.deepEqual(r.json.data.missing, []);
    assert.equal(r.json.data.paid, 1);
    assert.equal((await list(m.token)).basic, 100);
    assert.equal(await Reward.countDocuments({ user: m.user._id, key: "profile:basic" }), 1);
});

test("#165 a Professional's Basic counts only the Professional questions", async () => {
    const m = await H.member({ category: "b2b" });
    let r = await save(m.token, "basic", { p1: "a", p2: "a", p3: "a" });
    assert.equal(r.json.data.complete, false, r.text);
    assert.deepEqual(r.json.data.missing, ["p4"]);
    r = await save(m.token, "basic", { p4: "a" });
    assert.equal(r.json.data.complete, true, r.text);
    assert.equal(r.json.data.paid, 1);
});

test("#165 deleted / switched-off questions, page titles and names with capitals do not hold a profile back", async () => {
    const m = await H.member({ category: "b2c" });
    const r = await save(m.token, "hobbies", { d1: "a", d2: "a" });
    assert.equal(r.json.data.complete, true, r.text);
    assert.equal(r.json.data.paid, 1);
});

test("#165 hidden follow-up questions complete the profile even when they are more than half of it", async () => {
    const m = await H.member({ category: "b2c" });
    await aboutYouDone(m.token);
    let r = await save(m.token, "travel", { top1: "a", top2: "a", _hidden: ["fu1", "fu2", "fu3", "fu4", "fu5", "fu6"] });
    assert.equal(r.json.data.complete, true, r.text);
    assert.equal(r.json.data.paid, 1);
});

test("#165 the hidden list still cannot skip a profile's own (top-level) questions", async () => {
    const m = await H.member({ category: "b2c" });
    await aboutYouDone(m.token);
    const r = await save(m.token, "travel", { _hidden: ["top1", "top2", "fu1", "fu2", "fu3", "fu4", "fu5", "fu6"] });
    assert.equal(r.json.data.complete, false, r.text);
    assert.equal(r.json.data.paid, 0);
});
