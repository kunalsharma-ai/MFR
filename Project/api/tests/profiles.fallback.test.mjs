// Kunal, 30 Nov 2026: no profiles and no surveys for Teens (and others). With no profile flagged isPrimary in the
// database (scripts/profiles-primary-2026-11/set-primary.mjs not run), the profile list now flags the About You
// profiles itself, so the member screen and the server lock agree, Teens included.
//   node --test --test-force-exit tests/profiles.fallback.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { start, Models } from "./helpers/harness.mjs";

const H = await start("mfr_primary_fallback");
test.after(() => H.stop());
const { Profile, Question } = Models;
const mk = async (slug, category, order) => {
    await Question.create({ name: `q-${slug}`, label: slug, type: "radio", category: [category], origin: H.ORIGIN });
    await Profile.create({ name: slug, slug, category, pages: [[`Page ${slug}`, `q-${slug}`]], sortOrder: order, origin: H.ORIGIN });
};
const primaries = (r) => r.json.data.filter((p) => p.isPrimary).map((p) => p.slug).sort();

test("no isPrimary flags: the profile list flags the primary profiles for adults and Teens", async () => {
    for (const [i, s] of ["basic", "professional", "educational", "shopping", "banking-financial-services", "health-wellness"].entries()) await mk(s, "b2c", i);
    for (const [i, s] of ["teen-basic", "teen-education", "teen-gaming", "teen-music"].entries()) await mk(s, "b2c-minor", i);

    const adult = await H.member({ category: "b2c" });
    const a = await H.call("POST", "/api/v1/profile", { category: "b2c" }, adult.token);
    assert.equal(a.json.status, "success", a.text);
    assert.deepEqual(primaries(a), ["banking-financial-services", "basic", "educational", "professional"]);

    const teen = await H.member({ category: "b2c-minor", dob: new Date("2011-03-01") });
    const t = await H.call("POST", "/api/v1/profile", { category: "b2c-minor" }, teen.token);
    assert.equal(t.json.status, "success", t.text);
    assert.deepEqual(primaries(t), ["teen-basic", "teen-education"]);
    // the server lock agrees: a primary profile saves, a topic profile waits until the primaries are done
    assert.equal((await H.call("PATCH", "/api/v1/me/profile", { "q-teen-basic": "a" }, teen.token)).json.status, "success");
    assert.equal((await H.call("PATCH", "/api/v1/me/profile", { "q-teen-gaming": "a" }, teen.token)).status, 403);

    // once profiles are flagged in the database, the flags win
    await Profile.updateOne({ slug: "shopping", origin: H.ORIGIN }, { $set: { isPrimary: true } });
    assert.deepEqual(primaries(await H.call("POST", "/api/v1/profile", { category: "b2c" }, adult.token)), ["shopping"]);
});
