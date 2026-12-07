// Issue #169 ("Points in Header not updating"): when a profile is completed, the header points, the Prize Machine, the
// Survey History table, Recent Rewards and the Activity timeline must all show it. They all read the server's records,
// and the server only writes them once it counts the profile complete. Here with the case behind #165: Consumer and
// Professional both have a "basic" profile with their own questions.
//   node --test --test-force-exit tests/points.screens.issue169.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { start, Models } from "./helpers/harness.mjs";

const H = await start("mfr_issue169");
test.after(() => H.stop());
const { Question, Option, Profile } = Models;
const sel = async (name, category) => {
    await Question.create({ name, label: name, type: "select", category: [category], origin: H.ORIGIN });
    await Option.create({ question: name, value: "a", label: "A", origin: H.ORIGIN });
};
for (const n of ["c1", "c2"]) await sel(n, "b2c");
for (const n of ["p1", "p2", "p3"]) await sel(n, "b2b");
await Profile.create({ name: "Basic", slug: "basic", category: "b2c", sortOrder: 1, isPrimary: true, points: 50, origin: H.ORIGIN, pages: [["About you", "c1", "c2"]] });
await Profile.create({ name: "Basic", slug: "basic", category: "b2b", sortOrder: 1, isPrimary: true, points: 60, origin: H.ORIGIN, pages: [["About you", "p1", "p2", "p3"]] });

// what each screen reads
async function screens(token) {
    const pts = (await H.call("GET", "/api/v1/me/points", null, token)).json.data; // header points + Prize Machine
    const recent = (await H.call("POST", "/api/v1/rewards", {}, token)).json.data; // Recent Rewards
    const history = (await H.call("POST", "/api/v1/response", {}, token)).json.data; // Survey History + Activity
    const summary = (await H.call("GET", "/api/v1/engagement/summary", null, token)).json.data; // points ledger
    const list = (await H.call("POST", "/api/v1/profile", { category: "x" }, token)).json.data; // Prize Machine / profile cards
    return { pts, recent, history, summary, list };
}

for (const [category, answers, points] of [["b2c", { c1: "a", c2: "a" }, 50], ["b2b", { p1: "a", p2: "a", p3: "a" }, 60]]) {
    test(`#169 a completed ${category} profile reaches every screen at once, paid once`, async () => {
        const m = await H.member({ category });
        const before = await screens(m.token);
        assert.equal(Number(before.pts.totalPoints) || 0, 0);

        const r = await H.call("PATCH", "/api/v1/me/profile?profile=basic", answers, m.token);
        assert.equal(r.json.status, "success", r.text);
        assert.equal(r.json.data.complete, true, r.text);
        assert.equal(r.json.data.paid, 1);
        assert.equal(r.json.data.earned, points, "the save answers with the new header total");

        const s = await screens(m.token);
        assert.equal(Number(s.pts.totalPoints), points, "header points");
        assert.ok(s.recent.some((x) => x.category === "profile" && x.points === points), `recent rewards: ${JSON.stringify(s.recent)}`);
        assert.ok(s.history.some((x) => (x.survey?.slug || x.slug) === "basic" && x.status === "complete"), `history: ${JSON.stringify(s.history)}`);
        assert.equal(s.summary.balances.earned, points, "ledger");

        // saving again pays nothing more
        const again = await H.call("PATCH", "/api/v1/me/profile?profile=basic", answers, m.token);
        assert.equal(again.json.data.paid, 0);
        assert.equal(Number((await screens(m.token)).pts.totalPoints), points);
    });
}
