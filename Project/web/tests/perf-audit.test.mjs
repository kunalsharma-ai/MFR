// Dec 2026 performance audit: fewer requests and smaller downloads on the member pages.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createQuestionBatcher } from "../src/util/questionBatch.mjs";

const src = (p) => fs.readFileSync(path.resolve(import.meta.dirname, "../src", p), "utf8");

test("question definitions asked for together go out as one request", async () => {
  const calls = [];
  const read = createQuestionBatcher(async (body) => {
    calls.push(body);
    return { status: "success", data: [{ name: "age" }, { name: "gender" }, { name: "fav_sport" }] };
  });
  const [a, g, f, a2, none] = await Promise.all([read("age"), read("gender"), read("Fav_Sport "), read("age"), read("nope")]);
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0], { name: { $in: ["age", "gender", "Fav_Sport ", "nope"] } });
  assert.deepEqual(a.data, [{ name: "age" }]);
  assert.deepEqual(a2.data, [{ name: "age" }]);
  assert.deepEqual(g.data, [{ name: "gender" }]);
  assert.deepEqual(f.data, [{ name: "fav_sport" }], "a name with capitals or spaces finds the bank's lower-case name");
  assert.deepEqual(none.data, []);
});

test("a single question is asked as before, and an error answer reaches every caller", async () => {
  const calls = [];
  const read = createQuestionBatcher(async (body) => { calls.push(body); return { status: "error", message: "x" }; });
  assert.equal((await read("age")).status, "error");
  assert.deepEqual(calls[0], { name: "age" });
});

test("a long page is split into parts of 100 names", async () => {
  const calls = [];
  const read = createQuestionBatcher(async (body) => { calls.push(body); return { status: "success", data: body.name.$in.map((name) => ({ name })) }; });
  const names = Array.from({ length: 150 }, (_, i) => `q${i}`);
  const out = await Promise.all(names.map(read));
  assert.equal(calls.length, 2);
  assert.equal(out[149].data[0].name, "q149");
});

test("the profile form and the survey form read questions through the batcher", () => {
  assert.match(src("app/(memberpages)/member/(member pages)/profiles/ps/PsFlow.jsx"), /await readQuestion\(n\)/);
  assert.match(src("app/(memberpages)/survey/components/Question.jsx"), /await readQuestion\(que\)/);
});

test("a follow-up read before its parent is answered asks the server for the parent-free options only", () => {
  assert.match(src("app/(memberpages)/member/(member pages)/profiles/ps/PsFlow.jsx"), /\?free=1/);
});

test("the old dashboard and the old Profiles design are not part of the Dashboard, Surveys and Profiles downloads", () => {
  assert.doesNotMatch(src("app/(memberpages)/member/(member pages)/dashboard/page.jsx"), /from "\.\/legacy\.jsx"/);
  assert.doesNotMatch(src("app/(memberpages)/member/(member pages)/surveys/page.jsx"), /dashboard\/page/);
  const profiles = src("app/(memberpages)/member/(member pages)/profiles/page.jsx");
  assert.match(profiles, /React\.lazy\(\(\) => import\("\.\/ClassicProfiles\.jsx"\)\)/);
  assert.doesNotMatch(profiles, /survey\/components\/Survey"/);
});

// Kunal's live capture (7 Dec 2026, after #193/#195): POST rewards and POST me/survey still went out twice per page.
test("the paid-profiles read and the ledger send the same rewards body, so they go out once", () => {
  const hook = src("hooks/useRewardsRefresh.js");
  assert.match(hook, /api\.post\("\/api\/v1\/rewards", \{\}\)/);
  assert.doesNotMatch(hook, /api\.post\("\/api\/v1\/rewards", \{\s*user:/);
  assert.match(src("app/(memberpages)/member/hub/data.js"), /api\.post\("\/api\/v1\/rewards", \{\}\)/);
});

test("the open surveys come from the member's one survey list, not a second request", () => {
  const s = src("app/(memberpages)/member/hub/surveys.jsx");
  assert.equal((s.match(/api\.post\("\/api\/v1\/me\/survey"/g) || []).length, 1);
  assert.match(s, /OPEN\.includes\(s\?\.participationStatus\) && \(!source \|\| s\?\.source === source\)/);
});
