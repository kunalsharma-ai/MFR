// Issue #157 "Questions not showing in Profiles": the question is in the profile and has options, but the member sees none.
// Issue #156 "Reward Points not updating on completing a survey/profile": every way answers are saved settles the completion.
//   node --test --test-force-exit tests/issues.156-157.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { start, Models } from "./helpers/harness.mjs";

const H = await start("mfr_issue157");
test.after(() => H.stop());
const { Question, Option, Profile, Reward } = Models;
const opt = (question, value, parentValue = []) => Option.create({ question, value, label: value.toUpperCase(), parentValue, origin: H.ORIGIN });
const follow = (token, name, parentValue) => H.call("POST", `/api/v1/option/${name}`, { parentValue }, token);

test("#157 a follow-up question finds its options when the parent value is saved with other capitals or spaces", async () => {
    await Question.create({ name: "veh_type", label: "Vehicle", type: "select", category: ["b2c"], origin: H.ORIGIN });
    await Question.create({ name: "veh_count", label: "How many?", type: "select", parent: "veh_type", category: ["b2c"], origin: H.ORIGIN });
    await opt("veh_count", "1-2", ["Pickup  Truck "]);
    await opt("veh_count", "3-5", ["Pickup  Truck "]);
    await opt("veh_count", "9+", ["bus"]);
    const m = await H.member({ category: "b2c" });
    const r = await follow(m.token, "veh_count", "pickup truck");
    assert.deepEqual(r.json.data.map((o) => o.value).sort(), ["1-2", "3-5"], r.text);
    // an exact match is still used as before, and a multi-answer parent still works
    assert.deepEqual((await follow(m.token, "veh_count", ["bus"])).json.data.map((o) => o.value), ["9+"]);
});

test("#157 a follow-up question whose options do not depend on the parent's answer shows them", async () => {
    await Question.create({ name: "pet_food", label: "Pet food brand", type: "select", parent: "has_pet", category: ["b2c"], origin: H.ORIGIN });
    await opt("pet_food", "brand-a"); await opt("pet_food", "brand-b");
    const m = await H.member({ category: "b2c" });
    const r = await follow(m.token, "pet_food", "yes");
    assert.deepEqual(r.json.data.map((o) => o.value).sort(), ["brand-a", "brand-b"], r.text);
});

test("#157 an answer the bank has no follow-up options for still gets none", async () => {
    const m = await H.member({ category: "b2c" });
    const r = await follow(m.token, "veh_count", "boat");
    assert.deepEqual(r.json.data, [], r.text);
});

test("#157 a profile page name with other capitals or spaces finds the question", async () => {
    await Question.create({ name: "fav_sport", label: "Favourite sport", type: "select", category: ["b2c"], origin: H.ORIGIN });
    const m = await H.member({ category: "b2c" });
    const r = await H.call("POST", "/api/v1/question", { name: "Fav_Sport " }, m.token);
    assert.equal(r.json?.data?.length, 1, r.text);
    assert.equal(r.json.data[0].name, "fav_sport");
    await opt("fav_sport", "cricket");
    const o = await H.call("GET", "/api/v1/option/Fav_Sport%20", null, m.token);
    assert.deepEqual(o.json.data.map((x) => x.value), ["cricket"], o.text);
});

test("#156 answers saved from Settings / My Account that finish a profile pay it at once, once", async () => {
    await Question.create({ name: "socials_q", label: "Socials", type: "text", category: ["b2c"], origin: H.ORIGIN });
    await Profile.create({ name: "Social", slug: "social", category: "b2c", sortOrder: 9, origin: H.ORIGIN, pages: [["S", "socials_q"]] });
    const m = await H.member({ category: "b2c" });
    let r = await H.call("PATCH", "/api/v1/me/answer", { socials_q: "insta" }, m.token);
    assert.equal(r.json.status, "success", r.text);
    assert.equal(r.json.data.paid, 1, r.text);
    assert.equal(r.json.data.earned, 50);
    r = await H.call("PATCH", "/api/v1/me/answer", { socials_q: "x" }, m.token);
    assert.equal(r.json.data.paid, 0);
    assert.equal(await Reward.countDocuments({ user: m.user._id, key: "profile:social" }), 1);
    const pts = (await H.call("GET", "/api/v1/me/points", null, m.token)).json.data;
    assert.deepEqual(pts.profileRewards, [{ profile: "social", points: 50 }]);
});
