// MADP Panel API Contract 1.16.0, admin.profile_prompt: the "please finish your profile" pop-up of the member area
// (app/member/profilePrompt.js). Real routes and MongoDB: who sees it, when, where it leads, and what MADP sets and reads.
//   MONGO_URL=mongodb://127.0.0.1:27017/mfr_prompt node --test --test-force-exit tests/madp.profile-prompt.test.mjs
import test from "node:test";
import crypto from "node:crypto";
import http from "node:http";
import assert from "node:assert/strict";

process.env.JWT_SECRET = process.env.JWT_SECRET || "test-secret";
const SECRET = "test-admin-secret-0123456789abcdef";
const ORIGIN = "www.myfrequentrewards.com", OTHER = "www.myhealthopinions.com";
const CATEGORY = "b2c";
process.env.MADP_ADMIN_API_SECRETS = SECRET;
process.env.MADP_ADMIN_API_ORIGINS = `${ORIGIN},${OTHER}`;

const { default: mongoose } = await import("mongoose");
const { default: express } = await import("express");
const { default: cookieParser } = await import("cookie-parser");
const { default: fileUpload } = await import("express-fileupload");
const { default: appRoute } = await import("../app/routes/index.js");
const { setOrigin } = await import("../app/utils/index.js");
const { generate } = await import("../app/utils/token.js");
const { sign } = await import("../app/admin/auth.js");

await mongoose.connect(process.env.MONGO_URL || "mongodb://127.0.0.1:27017/mfr_profile_prompt");
await mongoose.connection.db.dropDatabase();
const IndexModels = await import("../app/model/index.js");
await Promise.all(Object.values(IndexModels).map((m) => m.init?.().then(() => m.createIndexes()).catch(() => {})));
const app = express();
app.use([express.json({ type: (req) => !req.url.startsWith("/api/v1/admin/") && /json/i.test(req.headers["content-type"] || "") }), cookieParser(), fileUpload(), setOrigin, appRoute]);
const server = await new Promise((r) => { const s = app.listen(0, "127.0.0.1", () => r(s)); });
const PORT = server.address().port;
test.after(async () => { server.close(); await mongoose.connection.db.dropDatabase(); await mongoose.disconnect(); });

async function call(method, p, body, { as = ORIGIN } = {}) {
    const path = `/api/v1/admin${p}`, raw = body ? JSON.stringify(body) : "", actor = "11111111-2222-4333-8444-555555555555";
    const ts = String(Math.floor(Date.now() / 1000)), nonce = crypto.randomBytes(16).toString("hex");
    const res = await fetch(`http://127.0.0.1:${PORT}${path}`, { method, body: raw || undefined, headers: { "content-type": "application/json", "x-madp-timestamp": ts, "x-madp-origin": as, "x-madp-actor": actor, "x-madp-nonce": nonce, "x-madp-signature": sign(SECRET, { nonce, timestamp: ts, method, path, origin: as, actor, body: raw }) } });
    return { status: res.status, body: await res.json().catch(() => ({})) };
}
/** A call from the member site: the Host header is the brand (setOrigin), so it goes through node:http. */
function member(method, p, tok, json) {
    const body = json ? Buffer.from(JSON.stringify(json)) : null;
    return new Promise((resolve, reject) => {
        const headers = { host: ORIGIN, ...(tok ? { authorization: `Bearer ${tok}` } : {}), ...(body ? { "content-type": "application/json", "content-length": body.length } : {}) };
        const r = http.request({ host: "127.0.0.1", port: PORT, method, path: `/api/v1${p}`, headers }, (res) => {
            let s = ""; res.on("data", (c) => (s += c)); res.on("end", () => { let j = {}; try { j = JSON.parse(s); } catch { /* not json */ } resolve({ status: res.statusCode, body: j }); });
        });
        r.on("error", reject);
        if (body) r.write(body);
        r.end();
    });
}
const db = mongoose.connection.db;
const up = true;
const person = async (first, more = {}) => (await db.collection("User").insertOne({ origin: ORIGIN, isActive: true, isDeleted: false, createdAt: new Date(), updatedAt: new Date(), name: { first, last: "Demo" }, mail: `${first.toLowerCase()}@example.invalid`, category: CATEGORY, ...more })).insertedId;
const asha = await person("Asha"), ravi = await person("Ravi");
const ashaToken = generate({ _id: String(asha), origin: ORIGIN }), raviToken = generate({ _id: String(ravi), origin: ORIGIN });

const REASON = "Switching the pop-up on for the demo";
const WORDS = { title: "Hi {name}, please complete your profile", message: "You have {left} questions left.", button: "Complete now", gapDays: 1, laterDays: 3 };
const save = (more = {}, opt) => call("PUT", "/profile-prompt", { on: [CATEGORY], ...WORDS, reason: REASON, ...more }, opt);
const ask = async (tok) => { const r = await member("GET", "/me/profile-prompt", tok); assert.equal(r.body.status, "success", JSON.stringify(r.body)); return r.body.data; };
const did = async (tok, event) => (await member("POST", "/me/profile-prompt", tok, { event })).body;
const answer = (user, ...names) => db.collection("Answer").insertMany(names.map((question) => ({ user: String(user), question, answer: ["yes"], origin: ORIGIN, isActive: true, isDeleted: false })));
const DAY = 24 * 60 * 60 * 1000;
/** Moves what the member did back in time, as if `days` days had passed. */
const later = async (user, days) => {
    const d = await db.collection("ProfilePrompt").findOne({ user: String(user) });
    const back = (v) => (v ? new Date(v.getTime() - days * DAY) : v);
    await db.collection("ProfilePrompt").updateOne({ _id: d._id }, { $set: { lastShownAt: back(d.lastShownAt), ...(d.laterUntil ? { laterUntil: back(d.laterUntil) } : {}) } });
};
const segment = async (category = CATEGORY) => (await call("GET", "/profile-prompt")).body.data.segments.find((s) => s.category === category);
const NOW = new Date();
const base = { origin: ORIGIN, isActive: true, isDeleted: false, createdAt: NOW, updatedAt: NOW };

/** Basic (primary): two required questions, an optional one and a follow-up; Shopping stays locked until Basic is done. */
async function bank() {
    const q = (name, more = {}) => ({ ...base, name, label: name, type: "text", category: [CATEGORY], parent: null, ...more });
    await db.collection("Question").insertMany([q("zz-one"), q("zz-two"), q("zz-opt", { isRequired: false }), q("zz-two-more", { parent: "zz-two" }), q("zz-shop")]);
    await db.collection("Profile").insertMany([
        { ...base, slug: "basic", name: "Basic Profile", category: CATEGORY, sortOrder: 1, points: 50, isPrimary: true, pages: [["Page", "zz-one", "zz-opt", "zz-two", "zz-two-more"]] },
        { ...base, slug: "shopping", name: "Demo shopping", category: CATEGORY, sortOrder: 2, points: 50, isPrimary: false, pages: [["Page", "zz-shop"]] },
    ]);
}

test("discovery declares admin.profile_prompt on contract 1.16.0", async () => {
    const { CONTRACT_VERSION, CAPABILITIES } = await import("../app/admin/contract.js");
    assert.ok(["1.16.0", "1.18.0", "1.19.0", "1.20.0", "1.21.0", "1.22.0", "1.23.0", "1.24.0", "1.25.0", "1.26.0"].includes(CONTRACT_VERSION));
    assert.ok(CAPABILITIES.includes("admin.profile_prompt"));
});

test("off until MADP switches a segment on, and the setting is checked before it is saved", async (t) => {
    if (!up) return t.skip("no MongoDB");
    await bank();
    assert.deepEqual(await ask(ashaToken), { show: false });
    assert.equal((await did(ashaToken, "shown")).data.recorded, false);
    const first = (await call("GET", "/profile-prompt")).body.data;
    assert.ok(first.segments.length && first.segments.every((s) => s.on === false));
    assert.equal(first.gapDays, 1);
    assert.equal(first.laterDays, 3);
    for (const [bad, code] of [[{ reason: "" }, "reason_required"], [{ on: ["nobody"] }, "invalid_value"], [{ title: " " }, "invalid_value"], [{ message: "<b>Hi</b>" }, "invalid_value"], [{ button: "x".repeat(31) }, "invalid_value"], [{ gapDays: 0 }, "invalid_value"], [{ laterDays: 61 }, "invalid_value"]]) {
        const r = await save(bad);
        assert.ok(r.status >= 400 && r.status < 500, JSON.stringify(bad));
        assert.ok(JSON.stringify(r.body).includes(code), JSON.stringify(r.body));
    }
    assert.equal(await db.collection("ProfilePromptSetting").countDocuments(), 0);
    const r = await save();
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.data.segments.find((s) => s.category === CATEGORY).on, true);
    assert.equal(r.body.data.reason, REASON);
    // the other brand keeps its own (empty) setting
    assert.ok((await call("GET", "/profile-prompt", null, { as: OTHER })).body.data.segments.every((s) => !s.on));
});

test("asks for the open profile with a question left; optional questions and locked profiles don't count", async (t) => {
    if (!up) return t.skip("no MongoDB");
    const p = await ask(ashaToken);
    assert.deepEqual(p, { show: true, title: "Hi Asha, please complete your profile", message: "You have 2 questions left.", button: "Complete now", left: 2, slug: "basic" });
    // looking is not showing: it stays until the page says it was shown
    assert.equal((await ask(ashaToken)).show, true);
    // answering a question opens its follow-up
    await answer(asha, "zz-two");
    assert.equal((await ask(ashaToken)).left, 2);
});

test("once a day, and quiet for three days after Later", async (t) => {
    if (!up) return t.skip("no MongoDB");
    assert.equal((await did(ashaToken, "shown")).data.recorded, true);
    assert.equal((await ask(ashaToken)).show, false);
    await later(asha, 1);
    assert.equal((await ask(ashaToken)).show, true);
    await did(ashaToken, "shown");
    assert.equal((await did(ashaToken, "later")).data.recorded, true);
    await later(asha, 2);
    assert.equal((await ask(ashaToken)).show, false);
    await later(asha, 1.1);
    assert.equal((await ask(ashaToken)).show, true);
    // a button without a pop-up, or an event that does not exist, records nothing
    assert.equal((await did(raviToken, "open")).data.recorded, false);
    assert.notEqual((await did(raviToken, "deleted")).status, "success");
    assert.equal(await db.collection("ProfilePrompt").countDocuments({ user: String(ravi) }), 0);
});

test("goes on to the next profile, stops when everything is answered and counts the member as finished", async (t) => {
    if (!up) return t.skip("no MongoDB");
    await did(ashaToken, "shown");
    await did(ashaToken, "open");
    await answer(asha, "zz-one", "zz-two-more");
    assert.equal((await ask(ashaToken)).show, false); // shown today
    assert.equal((await segment()).completed, 0);
    await later(asha, 1);
    const p = await ask(ashaToken);
    assert.equal(p.slug, "shopping");
    assert.equal(p.left, 1);
    await did(ashaToken, "shown");
    await answer(asha, "zz-shop");
    assert.equal((await ask(ashaToken)).show, false);
    assert.deepEqual(await segment(), { category: CATEGORY, on: true, members: 1, shown: 4, opened: 1, later: 1, completed: 1 });
    // a new question later: asked again, and no longer counted as finished
    await later(asha, 1);
    await db.collection("Answer").deleteOne({ user: String(asha), question: "zz-shop" });
    assert.equal((await ask(ashaToken)).slug, "shopping");
    await did(ashaToken, "shown");
    assert.equal((await segment()).completed, 0);
});

test("a teen is asked only once the parent or guardian has approved", async (t) => {
    if (!up) return t.skip("no MongoDB");
    const TEEN = "minor";
    await db.collection("Question").insertOne({ ...base, name: "zz-teen", label: "Teen", type: "text", category: [TEEN], parent: null });
    await db.collection("Profile").insertOne({ ...base, slug: "teen-basic", name: "Teen basic", category: TEEN, sortOrder: 1, points: 50, pages: [["Page", "zz-teen"]] });
    const teen = (await db.collection("User").insertOne({ ...base, name: { first: "Tara", last: "Demo" }, mail: "tara@example.invalid", category: TEEN, dob: new Date("2012-01-01"), role: "user" })).insertedId;
    const teenToken = generate({ _id: String(teen), origin: ORIGIN });
    const guardian = (await db.collection("TeenGuardian").insertOne({ ...base, email: "parent@example.invalid", onboarding: { submittedAt: NOW, answers: {} } })).insertedId;
    const reg = (await db.collection("TeenRegistration").insertOne({ ...base, teen, guardian, status: "pending_guardian", decision: { value: "yes", at: NOW } })).insertedId;
    await db.collection("TeenConsent").insertOne({ ...base, registration: reg, party: "guardian", acceptedAt: NOW });
    assert.equal((await save({ on: [CATEGORY, TEEN] })).status, 200);
    assert.deepEqual(await ask(teenToken), { show: false });
    await db.collection("TeenRegistration").updateOne({ _id: reg }, { $set: { status: "active" } });
    const p = await ask(teenToken);
    assert.equal(p.show, true);
    assert.equal(p.left, 1);
    assert.equal(p.slug, "teen-basic");
});

test("two tabs at once make one record; switching off stops it at once", async (t) => {
    if (!up) return t.skip("no MongoDB");
    await Promise.all([1, 2, 3, 4].map(() => did(raviToken, "shown")));
    const rows = await db.collection("ProfilePrompt").find({ user: String(ravi) }).toArray();
    assert.equal(rows.length, 1);
    assert.equal(rows[0].shown, 4);
    await later(ravi, 2);
    assert.equal((await ask(raviToken)).show, true);
    assert.equal((await save({ on: [] })).status, 200);
    assert.equal((await ask(raviToken)).show, false);
    // needs a signed-in member
    assert.notEqual((await member("GET", "/me/profile-prompt")).body.status, "success");
});
