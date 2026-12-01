// Issue #149: "Profiles questions not showing": a profile or survey asks questions that have options, but the member
// sees none. The profile and survey forms ask POST /api/v1/question { name } and show the question only when exactly one
// comes back. A question placed in a profile from the super admin console whose segment list does not name the member's
// segment came back as none, and a question saved for two other segments came back as two; both left the page empty.
//   node --test --test-force-exit tests/questions.show.issue149.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { start, Models } from "./helpers/harness.mjs";

const H = await start("mfr_issue149");
test.after(() => H.stop());
const { Question, Option } = Models;
const ask = (token, name) => H.call("POST", "/api/v1/question", { name }, token);

test("#149 a question asked by a profile is returned to the member even when its segment list does not name theirs", async () => {
    await Question.create({ name: "car_brand", label: "Which car?", type: "select", category: ["b2b"], origin: H.ORIGIN });
    await Option.create({ question: "car_brand", value: "a", label: "A", origin: H.ORIGIN });
    const m = await H.member({ category: "b2c" });
    const r = await ask(m.token, "car_brand");
    assert.equal(r.json.status, "success", r.text);
    assert.equal(r.json.data.length, 1, r.text);
    assert.equal(r.json.data[0].name, "car_brand");
    const o = await H.call("GET", "/api/v1/option/car_brand", null, m.token);
    assert.equal(o.json.data.length, 1, o.text);
});

test("#149 a question saved once per other segment comes back once; the member's own segment wins", async () => {
    await Question.create({ name: "tv_hours", label: "TV (b2b)", type: "select", category: ["b2b"], origin: H.ORIGIN });
    await Question.create({ name: "tv_hours", label: "TV (teen)", type: "select", category: ["b2c-minor"], origin: H.ORIGIN });
    const m = await H.member({ category: "b2c" });
    let r = await ask(m.token, "tv_hours");
    assert.equal(r.json.data.length, 1, r.text);
    await Question.create({ name: "tv_hours", label: "TV (b2c)", type: "select", category: ["b2c"], origin: H.ORIGIN });
    r = await ask(m.token, "tv_hours");
    assert.equal(r.json.data.length, 1, r.text);
    assert.equal(r.json.data[0].label, "TV (b2c)");
});

test("#149 a page of names ($in) gets one copy of each, including ones outside the member's segment", async () => {
    await Question.create({ name: "pg_a", label: "A", type: "select", category: ["b2c"], origin: H.ORIGIN });
    await Question.create({ name: "pg_b", label: "B", type: "select", category: ["b2b"], origin: H.ORIGIN });
    const m = await H.member({ category: "b2c" });
    const r = await ask(m.token, { $in: ["pg_a", "pg_b"] });
    assert.deepEqual(r.json.data.map((q) => q.name).sort(), ["pg_a", "pg_b"], r.text);
});

test("#149 a question from another brand is still never returned", async () => {
    await Question.create({ name: "other_brand_q", label: "X", type: "select", category: ["b2c"], origin: "www.myhealthopinions.com" });
    const m = await H.member({ category: "b2c" });
    const r = await ask(m.token, "other_brand_q");
    assert.deepEqual(r.json.data, [], r.text);
});
