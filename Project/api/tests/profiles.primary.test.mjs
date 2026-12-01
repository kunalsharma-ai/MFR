// Profile suggestions (Kunal, 30 Nov 2026), real routes and MongoDB:
//   1. profiles come in the admin's sort order (never alphabetical)
//   2. a chained question loses its answer when the question above it is emptied, and an empty answer counts as none
//   3. profiles flagged isPrimary are the ones to finish first; then every other profile opens together
//   teen guardian form: answers to questions the form did not show are dropped
//   MONGO_URL=mongodb://127.0.0.1:27017/mfr_primary node --test --test-force-exit tests/profiles.primary.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import dns from "node:dns";

dns.resolveMx = (domain, cb) => cb(null, [{ exchange: `mx.${domain}`, priority: 10 }]);
process.env.JWT_SECRET = process.env.JWT_SECRET || "test-secret";

const { default: mongoose } = await import("mongoose");
const { default: express } = await import("express");
const { default: cookieParser } = await import("cookie-parser");
const { default: appRoute } = await import("../app/routes/index.js");
const { setOrigin, Token } = await import("../app/utils/index.js");
const Models = await import("../app/model/index.js");
const { plan, PRIMARY_GROUPS } = await import("../scripts/profiles-primary-2026-11/set-primary.mjs");
const R = await import("../app/teen/rules.js");

await mongoose.connect(process.env.MONGO_URL || `mongodb://127.0.0.1:27017/mfr_primary_${Date.now()}`);
await mongoose.connection.db.dropDatabase();
await Promise.all(Object.values(Models).map((m) => m.init?.().then(() => m.createIndexes()).catch(() => {})));
const app = express();
app.use([express.json(), cookieParser(), setOrigin, appRoute]);
const server = await new Promise((r) => { const s = app.listen(0, "127.0.0.1", () => r(s)); });
const BASE = `http://127.0.0.1:${server.address().port}`;
const ORIGIN = `127.0.0.1:${server.address().port}`;
test.after(async () => {
    server.close();
    await mongoose.connection.db.dropDatabase().catch(() => {});
    await mongoose.disconnect();
    setTimeout(() => process.exit(), 300).unref();
});

let ip = 0;
async function call(method, url, body, token) {
    const headers = { "content-type": "application/json", "x-real-ip": `10.9.0.${(ip++ % 250) + 1}` };
    if (token) headers.authorization = `Bearer ${token}`;
    const res = await fetch(`${BASE}${url}`, { method, headers, body: body ? JSON.stringify(body) : undefined });
    return { status: res.status, json: await res.json().catch(() => ({})) };
}
let n = 0;
async function member() {
    n += 1;
    const u = await Models.User.create({
        name: { first: `P${n}`, last: "Member" }, gender: "Female", dob: new Date("1990-01-01"),
        mail: `p-${n}-${Date.now()}@example.com`, timezone: "Asia/Kolkata", category: "b2c", origin: ORIGIN,
    });
    return { id: u._id, token: Token.generate({ _id: String(u._id), origin: ORIGIN }) };
}

// zeta and alpha come before basic in the admin order; alphabetical order would put alpha first
const PROFILES = [["zeta", 1, false], ["alpha", 2, false], ["basic", 3, true], ["educational", 4, true], ["shopping", 5, false]];
for (const [slug, sortOrder, isPrimary] of PROFILES) {
    await Models.Question.create({ name: `q-${slug}`, label: slug, type: "radio", category: ["b2c"], origin: ORIGIN });
    await Models.Option.create({ question: `q-${slug}`, value: "opt", label: "Opt", origin: ORIGIN });
    await Models.Profile.create({ name: slug, slug, category: "b2c", pages: [[`Page ${slug}`, `q-${slug}`]], sortOrder, isPrimary, origin: ORIGIN });
}
// a chain on the shopping profile: q-car -> q-brand -> q-model
await Models.Question.create({ name: "q-car", label: "car?", type: "radio", category: ["b2c"], origin: ORIGIN });
await Models.Question.create({ name: "q-brand", label: "brand", type: "radio", parent: "q-car", category: ["b2c"], origin: ORIGIN });
await Models.Question.create({ name: "q-model", label: "model", type: "radio", parent: "q-brand", category: ["b2c"], origin: ORIGIN });
// option questions need options in the bank to be answerable (issue #160)
for (const name of ["q-car", "q-brand", "q-model"]) await Models.Option.create({ question: name, value: "opt", label: "Opt", origin: ORIGIN });
await Models.Profile.updateOne({ slug: "shopping", origin: ORIGIN }, { $set: { pages: [["Page", "q-shopping", "q-car", "q-brand", "q-model"]] } });

test("1. the member's profile list follows the admin sort order and says which are primary", async () => {
    const m = await member();
    const r = await call("POST", "/api/v1/profile", { category: "b2c" }, m.token);
    assert.equal(r.json.status, "success", JSON.stringify(r.json));
    assert.deepEqual(r.json.data.map((p) => p.slug), ["zeta", "alpha", "basic", "educational", "shopping"]);
    assert.deepEqual(r.json.data.filter((p) => p.isPrimary).map((p) => p.slug), ["basic", "educational"]);
});

test("3. primary profiles first; once they are done every other profile opens at once", async () => {
    const m = await member();
    let ay = await call("GET", "/api/v1/me/about-you", null, m.token);
    assert.equal(ay.json.data.source, "primary");
    assert.deepEqual(ay.json.data.required.map((p) => p.slug), ["basic", "educational"]);
    assert.deepEqual(ay.json.data.locked.sort(), ["alpha", "shopping", "zeta"]);
    const blocked = await call("PATCH", "/api/v1/me/profile", { "q-zeta": "x" }, m.token);
    assert.equal(blocked.status, 403);
    await call("PATCH", "/api/v1/me/profile", { "q-basic": "x" }, m.token);
    await call("PATCH", "/api/v1/me/profile", { "q-educational": "x" }, m.token);
    ay = await call("GET", "/api/v1/me/about-you", null, m.token);
    assert.equal(ay.json.data.complete, true);
    assert.deepEqual(ay.json.data.locked, []);
    for (const q of ["q-zeta", "q-alpha", "q-shopping"]) {
        const r = await call("PATCH", "/api/v1/me/profile", { [q]: "x" }, m.token);
        assert.equal(r.json.status, "success", `${q}: ${JSON.stringify(r.json)}`);
    }
});

test("2. emptying a question clears the chain under it, and empty answers do not count", async () => {
    const m = await member();
    await call("PATCH", "/api/v1/me/profile", { "q-basic": "x", "q-educational": "x" }, m.token);
    await call("PATCH", "/api/v1/me/profile", { "q-shopping": "x", "q-car": "yes", "q-brand": "audi", "q-model": "a4" }, m.token);
    const status = async () => (await call("POST", "/api/v1/profile", { category: "b2c" }, m.token)).json.data.find((p) => p.slug === "shopping").status;
    assert.equal(await status(), 100);

    // the member now says no car: the form hides brand and model and sends the car question empty
    await call("PATCH", "/api/v1/me/profile", { "q-car": null }, m.token);
    const ans = await Models.Answers.find({ user: m.id, origin: ORIGIN, question: { $in: ["q-brand", "q-model"] } }).select("+answer").lean();
    assert.deepEqual(ans.map((a) => [a.question, a.answer]).sort(), [["q-brand", []], ["q-model", []]]);
    // car is empty, so it is not answered: the profile is no longer complete, and brand/model no longer apply
    assert.equal(await status(), 50);

    // an answer sent for a child in the same save is kept
    await call("PATCH", "/api/v1/me/profile", { "q-car": "yes", "q-brand": "bmw", "q-model": null }, m.token);
    const brand = await Models.Answers.findOne({ user: m.id, origin: ORIGIN, question: "q-brand" }).select("+answer").lean();
    assert.deepEqual(brand.answer, ["bmw"]);
});

test("set-primary script: the four primary profiles by slug group, per category", () => {
    const P = (slug, category = "b2c", isPrimary = false) => ({ _id: `${category}-${slug}`, slug, category, origin: "o", isPrimary });
    const steps = plan([P("basic"), P("educational"), P("professional"), P("banking-financial-services"), P("shopping", "b2c", true), P("teen-basic", "b2c-minor"), P("teen-education", "b2c-minor"), P("other", "x")]);
    const b2c = steps.find((s) => s.category === "b2c");
    assert.deepEqual(b2c.primary, ["basic", "educational", "professional", "banking-financial-services"]);
    assert.deepEqual(b2c.unset.map((p) => p.slug), ["shopping"]);
    assert.deepEqual(steps.find((s) => s.category === "b2c-minor").primary, ["teen-basic", "teen-education"]);
    assert.equal(steps.find((s) => s.category === "x").skipped, true);
    assert.equal(PRIMARY_GROUPS.length, 4);
});

test("teen guardian form: answers to questions that were not shown are dropped", () => {
    const survey = { questions: [{ n: "HQ2" }, { n: "HQ4", when: (a) => ["primary", "shared"].includes(a.HQ2) }, { n: "HQ5", when: (a) => Boolean(a.HQ4) }] };
    assert.deepEqual(R.dropHidden({ HQ2: "none", HQ4: "x", HQ5: "y" }, survey), { HQ2: "none" });
    assert.deepEqual(R.dropHidden({ HQ2: "primary", HQ4: "x", HQ5: "y" }, survey), { HQ2: "primary", HQ4: "x", HQ5: "y" });
});

test("points: primary profiles 50; other profiles 70 from 15 questions, else 50; admin points win", async () => {
    const { profilePoints } = await import("../app/member/profilePoints.js");
    const pages = (n) => [["Page", ...Array.from({ length: n }, (_, i) => `q${i}`)]];
    assert.equal(profilePoints({ slug: "travel", pages: pages(15) }), 70);
    assert.equal(profilePoints({ slug: "travel", pages: pages(12) }), 50);
    assert.equal(profilePoints({ slug: "basic", pages: pages(19) }), 50);
    assert.equal(profilePoints({ slug: "x", isPrimary: true, pages: pages(30) }), 50);
    assert.equal(profilePoints({ slug: "travel", points: 120, pages: pages(5) }), 120);
    const m = await member();
    const list = (await call("POST", "/api/v1/profile", { category: "b2c" }, m.token)).json.data;
    assert.equal(list.find((p) => p.slug === "shopping").points, 50);
});

// Issue #150 (1 Dec 2026): every completed profile is listed; the primary ones are tagged primary (shown as "Profile")
test("survey history: completed profile surveys and primary profiles are listed, primaries tagged", async () => {
    const m = await member();
    await call("PATCH", "/api/v1/me/profile", { "q-basic": "x", "q-educational": "x" }, m.token);
    await call("PATCH", "/api/v1/me/profile", { "q-alpha": "x" }, m.token);
    await call("GET", "/api/v1/me/points", null, m.token); // settles: pays every completed profile
    const today = new Date().toISOString().slice(0, 10);
    const r = await call("POST", "/api/v1/response", { status: { $nin: ["invited"] }, dateRange: [today, today] }, m.token);
    assert.equal(r.json.status, "success", JSON.stringify(r.json));
    const rows = r.json.data.filter((x) => x.source === "profile");
    assert.deepEqual(rows.map((x) => x.survey.slug).sort(), ["alpha", "basic", "educational"]);
    const alpha = rows.find((x) => x.survey.slug === "alpha");
    assert.equal(alpha.status, "complete");
    assert.equal(alpha.points, 50);
    assert.equal(alpha.primary, false);
    assert.ok(rows.filter((x) => x.survey.slug !== "alpha").every((x) => x.primary === true));
});
