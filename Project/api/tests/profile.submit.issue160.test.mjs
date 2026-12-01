// Issue #160 "submit nhi ho rha": after answering every question the profile form still said a question needs an answer.
// An option question with no options in the question bank is never shown by the form, so the member can never answer
// it; it kept the profile below 100 % (no completion, no points). It no longer counts until it has options.
//   node --test --test-force-exit tests/profile.submit.issue160.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { start, Models } from "./helpers/harness.mjs";

const H = await start("mfr_issue160");
test.after(() => H.stop());
const { Question, Option, Profile, Reward } = Models;

test("#160 a required option question with no options does not hold a profile back", async () => {
    await Question.create({ name: "fav_color", label: "Colour", type: "select", category: ["b2c"], origin: H.ORIGIN });
    await Option.create({ question: "fav_color", value: "red", label: "Red", origin: H.ORIGIN });
    await Question.create({ name: "empty_q", label: "No options yet", type: "select-single", category: ["b2c"], origin: H.ORIGIN });
    await Question.create({ name: "nick", label: "Nickname", type: "text", category: ["b2c"], origin: H.ORIGIN });
    await Profile.create({ name: "Lifestyle", slug: "lifestyle", category: "b2c", sortOrder: 1, origin: H.ORIGIN, pages: [["L", "fav_color", "empty_q", "nick"]] });
    const m = await H.member({ category: "b2c" });

    let r = await H.call("PATCH", "/api/v1/me/profile?profile=lifestyle", { fav_color: "red" }, m.token);
    assert.equal(r.json.data.complete, false, r.text);
    assert.deepEqual(r.json.data.missing, ["nick"], "only a question the member can answer is listed");

    r = await H.call("PATCH", "/api/v1/me/profile?profile=lifestyle", { nick: "kay" }, m.token);
    assert.equal(r.json.data.complete, true, r.text);
    assert.equal(r.json.data.paid, 1);
    assert.equal(await Reward.countDocuments({ user: m.user._id, key: "profile:lifestyle" }), 1);
});

test("#160 once the question gets options it is asked again for new members", async () => {
    await Option.create({ question: "empty_q", value: "a", label: "A", origin: H.ORIGIN });
    const m = await H.member({ category: "b2c" });
    const r = await H.call("PATCH", "/api/v1/me/profile?profile=lifestyle", { fav_color: "red", nick: "kay" }, m.token);
    assert.equal(r.json.data.complete, false, r.text);
    assert.deepEqual(r.json.data.missing, ["empty_q"]);
});
