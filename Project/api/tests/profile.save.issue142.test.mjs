// Issue #142: profile answers must be saved and the profile marked complete, with exactly what the profile form sends:
// every answer of the profile, hidden chained questions as null (and their _specify), and the respID the list gave.
//   node --test --test-force-exit tests/profile.save.issue142.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { start, Models } from "./helpers/harness.mjs";

const H = await start("mfr_issue142");
test.after(() => H.stop());
const { Question, Option, Profile } = Models;

const q = (name, type, parent, extra = {}) => Question.create({ name, label: name, type, parent, category: ["b2c"], origin: H.ORIGIN, ...extra });

async function seed(primary) {
    await q("education", "select");
    await q("ed_degree", "select", "education");
    await q("ed_institution", "text", "ed_degree");
    await q("ed_upgrade_plan", "select", "education");
    await q("household_size", "select");
    await q("middlename", "open end single line", undefined, { isRequired: false });
    await q("household_pets", "multiselect");
    await q("pet_type", "multiselect", "household_pets");
    await Profile.create({ name: "Basic", slug: "basic", category: "b2c", isPrimary: primary || undefined, sortOrder: 1, points: 50, origin: H.ORIGIN, pages: [["About", "middlename", "household_size"]] });
    await Profile.create({ name: "Educational", slug: "educational", category: "b2c", isPrimary: primary || undefined, sortOrder: 2, points: 50, origin: H.ORIGIN,
        pages: [["School", "education", "ed_degree", "ed_institution"], ["Plans", "ed_upgrade_plan"]] });
    await Profile.create({ name: "Home & pets", slug: "home-pet", category: "b2c", sortOrder: 3, points: 50, origin: H.ORIGIN, pages: [["Home", "household_pets", "pet_type"]] });
    // the option questions have options, as in the bank (#160: one without options is not asked, so it does not count)
    for (const [question, value] of [["education", "Less than high school"], ["ed_degree", "ba"], ["ed_upgrade_plan", "Associates Degree Program"], ["household_size", "3"], ["household_pets", "dog"], ["pet_type", "indoor"]])
        if (!(await Option.exists({ question, value, origin: H.ORIGIN }))) await Option.create({ question, value, label: value, origin: H.ORIGIN });
}

async function statusOf(token) {
    const r = await H.call("POST", "/api/v1/profile", { category: "b2c" }, token);
    assert.equal(r.json.status, "success", r.text);
    return Object.fromEntries(r.json.data.map((p) => [p.slug, p.status]));
}

for (const primary of [true, false]) {
    test(`#142 profile form save is stored and completes the profile (primary flags ${primary ? "set" : "not set"})`, async () => {
        await Promise.all([Question.deleteMany({}), Profile.deleteMany({})]);
        await seed(primary);
        const m = await H.member({ category: "b2c" });
        const before = await statusOf(m.token);
        assert.ok(before.basic < 100 && before.educational < 100, JSON.stringify(before));

        // Basic: one question
        let r = await H.call("PATCH", "/api/v1/me/profile", { household_size: "3", respID: "r0" }, m.token);
        assert.equal(r.json.status, "success", r.text);
        // Educational: as the form sends it after "Less than high school" (degree questions hidden, so sent empty)
        r = await H.call("PATCH", "/api/v1/me/profile", {
            education: "Less than high school", ed_degree: null, ed_degree_specify: null, ed_institution: null,
            ed_upgrade_plan: "Associates Degree Program", respID: "r1",
        }, m.token);
        assert.equal(r.json.status, "success", r.text);

        const got = await H.call("GET", "/api/v1/me/profile", null, m.token);
        assert.equal(got.json.data.household_size, "3", got.text);
        assert.equal(got.json.data.education, "Less than high school", got.text);
        assert.equal(got.json.data.ed_upgrade_plan, "Associates Degree Program", got.text);
        const after = await statusOf(m.token);
        assert.equal(after.basic, 100, JSON.stringify(after));
        assert.equal(after.educational, 100, JSON.stringify(after));

        // a topic profile (survey card) after the primaries
        r = await H.call("PATCH", "/api/v1/me/profile", { household_pets: ["dog", "cat"], pet_type: ["indoor"], respID: "r2" }, m.token);
        assert.equal(r.json.status, "success", r.text);
        const end = await statusOf(m.token);
        assert.equal(end["home-pet"], 100, JSON.stringify(end));

        // a required top-level question emptied later is no answer (#126): the profile is no longer complete
        r = await H.call("PATCH", "/api/v1/me/profile", { education: null }, m.token);
        assert.equal(r.json.status, "success", r.text);
        assert.ok((await statusOf(m.token)).educational < 100);
    });
}
