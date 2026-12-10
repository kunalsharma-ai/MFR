// Issue #240: Settings > Terms you accepted gets an Edit option. Optional terms switch on and off; a required term
// the member accepted stays; teens change theirs through Help.
//   node --test --test-force-exit tests/terms.edit.issue240.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { start, Models } from "./helpers/harness.mjs";

const H = await start("mfr_terms240");
test.after(() => H.stop());
const { Category, User } = Models;
const TERMS = [
    { name: "terms", body: "<p>I accept the <b>Terms of Use</b></p>", isRequired: true },
    { name: "research", body: "I agree to take part in research", isRequired: true },
    { name: "marketing", body: "Send me news and offers", isRequired: false },
    { name: "partners", body: "Share my profile with research partners", isRequired: false },
];
await Category.create({ name: "b2c", terms: TERMS, origin: H.ORIGIN });
await Category.create({ name: "b2b", terms: TERMS, origin: H.ORIGIN });

for (const [label, category] of [["Consumer", "b2c"], ["Professional", "b2b"]]) {
    test(`#240 ${label}: optional terms can be switched on and off; required ones stay`, async () => {
        const m = await H.member({ category, extra: { terms: ["terms", "research", "partners"] } });
        // withdraw "partners", add "marketing", try to drop the required "research", and slip in an unknown name
        let r = await H.call("PATCH", "/api/v1/me/terms", { accepted: ["terms", "marketing", "made-up"] }, m.token);
        assert.equal(r.status, 200, r.text);
        assert.equal(r.json.data.changed, true);
        const u = await User.findById(m.id).lean();
        assert.deepEqual([...u.terms].sort(), ["marketing", "research", "terms"]);
        assert.ok(u.termsAcceptance?.acceptedAt, "dated");
        assert.equal(u.marketingOptIn?.granted, true, "the marketing term keeps the e-mail opt-in in step");
        const items = r.json.data.items;
        assert.equal(items.find((i) => i.id === "partners").accepted, false);
        assert.equal(items.find((i) => i.id === "research").accepted, true);

        // switching marketing off again withdraws the opt-in
        r = await H.call("PATCH", "/api/v1/me/terms", { accepted: ["terms", "research"] }, m.token);
        assert.equal(r.status, 200, r.text);
        assert.equal((await User.findById(m.id).lean()).marketingOptIn?.granted, false);

        // the same choices again change nothing
        r = await H.call("PATCH", "/api/v1/me/terms", { accepted: ["terms", "research"] }, m.token);
        assert.equal(r.json.data.changed, false);
    });

    test(`#240 ${label}: a required term not accepted yet can be accepted here`, async () => {
        const m = await H.member({ category, extra: { terms: ["terms"] } });
        const r = await H.call("PATCH", "/api/v1/me/terms", { accepted: ["terms", "research"] }, m.token);
        assert.equal(r.status, 200, r.text);
        assert.deepEqual([...(await User.findById(m.id).lean()).terms].sort(), ["research", "terms"]);
    });
}

test("#240 Teen: terms agreed with a parent are changed through Help, not here", async () => {
    const m = await H.member({ category: "b2c-minor", dob: new Date("2011-01-01") });
    const r = await H.call("PATCH", "/api/v1/me/terms", { accepted: ["marketing"] }, m.token);
    assert.equal(r.status, 403, r.text);
    assert.equal(r.json.code, "teen");
});

test("#240 bad input and signed-out calls are refused", async () => {
    const m = await H.member({ category: "b2c" });
    assert.equal((await H.call("PATCH", "/api/v1/me/terms", { accepted: "terms" }, m.token)).status, 400);
    assert.equal((await H.call("PATCH", "/api/v1/me/terms", { accepted: [1] }, m.token)).status, 400);
    assert.notEqual((await H.call("PATCH", "/api/v1/me/terms", { accepted: [] }, null)).status, 200);
});
