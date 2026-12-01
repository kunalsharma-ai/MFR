// Issue #162: "once all visible questions are answered, the profile should submit, no matter if there is a hidden
// question or a question with no options". The form names the questions it could not show (_hidden); the profile then
// completes on the answers to the questions it showed, and is paid once. The marks cannot be used to skip a profile.
//   node --test --test-force-exit tests/profile.hidden.issue162.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { start, Models } from "./helpers/harness.mjs";

const H = await start("mfr_issue162");
test.after(() => H.stop());
const { Question, Option, Profile, Reward } = Models;
const sel = async (name) => {
    await Question.create({ name, label: name, type: "select", category: ["b2c"], origin: H.ORIGIN });
    await Option.create({ question: name, value: "a", label: "A", origin: H.ORIGIN });
};
const save = (token, body) => H.call("PATCH", "/api/v1/me/profile?profile=hobbies", body, token);

for (const n of ["h1", "h2", "h3", "h4", "h5", "h6"]) await sel(n);
await Profile.create({ name: "Hobbies", slug: "hobbies", category: "b2c", sortOrder: 1, origin: H.ORIGIN, pages: [["A", "h1", "h2", "h3"], ["B", "h4", "h5", "h6"]] });
const all = { h1: "a", h2: "a", h3: "a", h4: "a", h5: "a", h6: "a" };

test("#162 every shown question answered + the hidden ones named: the profile completes and is paid once", async () => {
    const m = await H.member({ category: "b2c" });
    let r = await save(m.token, { h1: "a", h2: "a", h3: "a", h4: "a" });
    assert.equal(r.json.data.complete, false, r.text);
    assert.deepEqual(r.json.data.missing.sort(), ["h5", "h6"]);
    r = await save(m.token, { _hidden: ["H5 ", "h6"] });
    assert.equal(r.json.status, "success", r.text);
    assert.equal(r.json.data.complete, true, r.text);
    assert.equal(r.json.data.paid, 1);
    r = await save(m.token, { h1: "a", _hidden: ["h5", "h6"] });
    assert.equal(r.json.data.paid, 0);
    assert.equal(await Reward.countDocuments({ user: m.user._id, key: "profile:hobbies" }), 1);
});

test("#162 the hidden list in the same save as the answers works too, and an answer to a hidden question still counts", async () => {
    const m = await H.member({ category: "b2c" });
    const r = await save(m.token, { h1: "a", h2: "a", h3: "a", h4: "a", h5: "a", _hidden: ["h6"] });
    assert.equal(r.json.data.complete, true, r.text);
    const raw = await Models.Answers.findOne({ user: m.user._id, question: "h5" }).select("+answer").lean();
    assert.deepEqual(raw.answer, ["a"]);
});

test("#162 the marks cannot skip a profile: more than half hidden, other profiles' questions, answered ones", async () => {
    const m = await H.member({ category: "b2c" });
    let r = await save(m.token, { h1: "a", h2: "a", _hidden: ["h3", "h4", "h5", "h6"] });
    assert.equal(r.json.data.complete, false, "4 of 6 hidden is ignored");
    r = await save(m.token, { h3: "a", h4: "a", _hidden: ["not-in-profile", "h1"] });
    assert.equal(r.json.data.complete, false);
    assert.deepEqual(r.json.data.missing.sort(), ["h5", "h6"]);
    r = await save(m.token, all);
    assert.equal(r.json.data.complete, true);
});
