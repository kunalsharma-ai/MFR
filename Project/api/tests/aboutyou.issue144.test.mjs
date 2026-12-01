// Issue #144: completing the Basic profile failed with "Finish your About You profiles first" (code about_you).
// Answering a Basic question clears its follow-up questions; one of them sat in a locked topic profile and was sent
// empty, and the About You lock refused the whole save. An empty value is no answer, so it must not be blocked; a real
// answer to a locked question still is.
//   node --test --test-force-exit tests/aboutyou.issue144.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { start, Models } from "./helpers/harness.mjs";

const H = await start("mfr_issue144");
test.after(() => H.stop());
const { Question, Profile } = Models;

const q = (name, parent) => Question.create({ name, label: name, type: "select", category: ["b2c"], parent, origin: H.ORIGIN });
await q("gender_identity");
await q("pregnancy", "gender_identity"); // follow-up of a Basic question, asked in a topic profile
await q("edu_level");
await q("fin_income");
await q("pro_job");
await Profile.create({ name: "Basic", slug: "basic", category: "b2c", sortOrder: 1, points: 50, origin: H.ORIGIN, pages: [["About", "gender_identity"]] });
await Profile.create({ name: "Educational", slug: "educational", category: "b2c", sortOrder: 2, points: 50, origin: H.ORIGIN, pages: [["School", "edu_level"]] });
await Profile.create({ name: "Financial", slug: "finance", category: "b2c", sortOrder: 3, points: 50, origin: H.ORIGIN, pages: [["Money", "fin_income"]] });
await Profile.create({ name: "Professional", slug: "professional", category: "b2c", sortOrder: 4, points: 50, origin: H.ORIGIN, pages: [["Work", "pro_job"]] });
await Profile.create({ name: "Health", slug: "health", category: "b2c", sortOrder: 5, points: 50, origin: H.ORIGIN, pages: [["Health", "pregnancy"]] });

test("#144 Basic saves when a follow-up from a locked profile is sent empty", async () => {
    const m = await H.member({ category: "b2c" });
    for (const empty of [null, "", [], [null]]) {
        const r = await H.call("PATCH", "/api/v1/me/profile", { gender_identity: "Male", pregnancy: empty, pregnancy_specify: null, respID: "r0" }, m.token);
        assert.equal(r.json.status, "success", `${JSON.stringify(empty)}: ${r.text}`);
    }
    const got = await H.call("GET", "/api/v1/me/profile", null, m.token);
    assert.equal(got.json.data.gender_identity, "Male", got.text);
    // the single-answer route behaves the same
    const a = await H.call("PATCH", "/api/v1/me/answer", { gender_identity: "Female", pregnancy: null }, m.token);
    assert.equal(a.json.status, "success", a.text);
});

test("#144 a real answer to a locked question is still refused until About You is done", async () => {
    const m = await H.member({ category: "b2c" });
    const r = await H.call("PATCH", "/api/v1/me/profile", { gender_identity: "Female", pregnancy: "No" }, m.token);
    assert.equal(r.status, 403, r.text);
    assert.equal(r.json.code, "about_you");
    const a = await H.call("PATCH", "/api/v1/me/answer", { pregnancy: "No" }, m.token);
    assert.equal(a.status, 403, a.text);
    assert.equal(await Models.Answers.countDocuments({ user: m.id, question: "pregnancy", answer: "No" }), 0);
});
