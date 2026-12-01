// Issue #157: questions with options must show in the profile form.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const flow = fs.readFileSync(path.resolve(import.meta.dirname, "../src/app/(memberpages)/member/(member pages)/profiles/ps/PsFlow.jsx"), "utf8");

test("#157 an income question is asked even when the member's country is not known yet", () => {
  assert.ok(!/if \(!country\) return null;/.test(flow), "income options were dropped without a country");
  assert.match(flow, /if \(country\) \{ try \{ list = moneyRanges\(list, country\); \}/);
});

test("#157 the form keeps the profile page's name for a question the bank keeps in lower case", () => {
  assert.match(flow, /resp\.data\.find\(\(q\) => q\?\.name === tidy\)/);
  assert.match(flow, /\{ \.\.\.def, name: n \}/);
});

// Issue #159: options are read with GET when there is no parent value; a follow-up keeps the options that do not
// depend on the parent's answer, so it is asked; options tied to a parent answer wait for it (POST).
test("#159 options are read with GET when there is no parent value, keeping parent-independent options", async () => {
  const src = flow.slice(flow.indexOf("const optionFn"), flow.indexOf("/* ---", flow.indexOf("const optionFn")));
  const calls = [];
  const api = {
    get: async (url) => { calls.push(["get", url]); return { data: [{ value: "a", parentValue: [] }, { value: "b", parentValue: ["yes"] }, { value: "c" }] }; },
    post: async (url, body) => { calls.push(["post", url, body]); return { data: [{ value: "b", parentValue: ["yes"] }] }; },
  };
  const filled = (v) => !(v === null || v === undefined || v === "" || (Array.isArray(v) && v.length === 0));
  const optionFn = new Function("api", "filled", "EXTRA_QUESTIONS", `${src}; return optionFn;`)(api, filled, {});
  assert.deepEqual((await optionFn("option", "q1", undefined, undefined)()).map((o) => o.value), ["a", "b", "c"], "no parent: every option");
  assert.deepEqual((await optionFn("option", "q2", null, "parent_q")()).map((o) => o.value), ["a", "c"], "parent not answered: only independent options");
  assert.deepEqual((await optionFn("option", "q2", [], "parent_q")()).map((o) => o.value), ["a", "c"]);
  assert.deepEqual((await optionFn("option", "q2", "yes", "parent_q")()).map((o) => o.value), ["b"], "parent answered: POST");
  assert.deepEqual(calls.map((c) => c[0]), ["get", "get", "get", "post"]);
  assert.deepEqual(calls[3][2], { parentValue: "yes" });
});

test("#162 the save names the questions the form could not show, and retries once when only those are missing", () => {
  assert.match(flow, /_hidden: \[\.\.\.unseenRef\.current\]/);
  assert.match(flow, /missing\.every\(\(n\) => !canShow\(n\)\)/);
  assert.match(flow, /api\.patch\(saveUrl, \{ _hidden: missing \}\)/);
  assert.match(flow, /trim\(\)\.toLowerCase\(\)\)\]/, "page names follow the bank's lower-case names");
});
