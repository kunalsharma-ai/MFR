// Dec 2026 performance audit: option reads are lean, cached for short lists, and ?free=1 keeps only the options that
// do not depend on the parent question's answer (a follow-up such as city read before the state is picked).
//   node --test --test-force-exit tests/perf.options.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { start, Models } from "./helpers/harness.mjs";

const H = await start("mfr_perf_options");
test.after(() => H.stop());
const { Option } = Models;
const opt = (question, value, parentValue) => Option.create({ question, value, label: value.toUpperCase(), ...(parentValue ? { parentValue } : {}), origin: H.ORIGIN });

test("?free=1 returns only the options without a parent value", async () => {
    await opt("pf_city", "any-town");
    await opt("pf_city", "pune", ["mh"]);
    await opt("pf_city", "delhi", ["dl"]);
    const m = await H.member({ category: "b2c" });
    const all = await H.call("GET", "/api/v1/option/pf_city", null, m.token);
    assert.deepEqual(all.json.data.map((o) => o.value).sort(), ["any-town", "delhi", "pune"], all.text);
    const free = await H.call("GET", "/api/v1/option/pf_city?free=1", null, m.token);
    assert.deepEqual(free.json.data.map((o) => o.value), ["any-town"], free.text);
    // the same fields as before: _id and id as strings, label, value, parentValue
    const o = all.json.data.find((x) => x.value === "pune");
    assert.equal(typeof o._id, "string");
    assert.equal(o.id, o._id);
    assert.deepEqual(o.parentValue, ["mh"]);
    assert.equal(o.label, "PUNE");
});

test("a saved option shows at once although the list is cached", async () => {
    const m = await H.member({ category: "b2c" });
    await opt("pf_color", "red");
    assert.deepEqual((await H.call("GET", "/api/v1/option/pf_color", null, m.token)).json.data.map((o) => o.value), ["red"]);
    await opt("pf_color", "blue");
    assert.deepEqual((await H.call("GET", "/api/v1/option/pf_color", null, m.token)).json.data.map((o) => o.value).sort(), ["blue", "red"]);
    await Option.deleteMany({ question: "pf_color", value: "red" });
    assert.deepEqual((await H.call("GET", "/api/v1/option/pf_color", null, m.token)).json.data.map((o) => o.value), ["blue"]);
});

test("a follow-up read with the parent's answer still gets its options (POST)", async () => {
    const m = await H.member({ category: "b2c" });
    const r = await H.call("POST", "/api/v1/option/pf_city", { parentValue: ["mh"] }, m.token);
    assert.deepEqual(r.json.data.map((o) => o.value), ["pune"], r.text);
});

test("question definitions can be read for many names in one call", async () => {
    const { Question } = Models;
    await Question.create({ name: "pf_q1", label: "One", type: "text", category: ["b2c"], origin: H.ORIGIN });
    await Question.create({ name: "pf_q2", label: "Two", type: "text", category: ["b2c"], origin: H.ORIGIN });
    const m = await H.member({ category: "b2c" });
    const r = await H.call("POST", "/api/v1/question", { name: { $in: ["pf_q1", "pf_q2", "pf_none"] } }, m.token);
    assert.deepEqual(r.json.data.map((q) => q.name).sort(), ["pf_q1", "pf_q2"], r.text);
});
