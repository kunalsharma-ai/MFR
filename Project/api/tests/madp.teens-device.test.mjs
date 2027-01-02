// MADP Panel API Contract 1.24.0: the device a member uses (admin.members.device), the parents of teens with an active
// permission (admin.teens.parents) and surveys for teens (admin.partner_surveys.teens).
// Needs a MongoDB: MONGO_TEST_URL, default mongodb://127.0.0.1:27017. Skips when none is reachable.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import express from "express";
import cookieParser from "cookie-parser";
import mongoose from "mongoose";

process.env.JWT_SECRET ||= "test-secret-for-the-madp-admin-api-0123456789";
const DB = `madp_teens_device_test_${process.pid}_${Date.now()}`;
const BASE = (process.env.MONGO_TEST_URL || "mongodb://127.0.0.1:27017").replace(/(\d)\/[^/]*$/, "$1");
const ORIGIN = "www.myfrequentrewards.com", OTHER = "www.other-brand.example";
const ADULT = "b2c", TEEN = "b2c-minor";

let up = false, server, url, Models, generate, adminToken;
const people = {};
const born = (years) => { const d = new Date(); d.setUTCFullYear(d.getUTCFullYear() - years, d.getUTCMonth(), d.getUTCDate() - 2); return d; };
const person = async (first, more = {}) => (people[first] = (await Models.User.collection.insertOne({
    origin: ORIGIN, role: "user", isActive: true, isDeleted: false, createdAt: new Date(), updatedAt: new Date(2026, 0, 1), name: { first, last: "Demo" },
    mail: `${first.toLowerCase()}@example.invalid`, category: ADULT, dob: born(30), isVerified: { email: "verified" }, ...more,
})).insertedId);

/** A teen and the parent's answer, kept the way this panel keeps it. */
let refs = 0;
async function teen(first, age, answer, origin = ORIGIN) {
    await person(first, { origin, category: TEEN, dob: born(age) });
    const guardian = await Models.TeenGuardian.create({ origin, relation: "mother", email: `parent.${first.toLowerCase()}@example.invalid`, name: { first: "Parent", last: "Demo" } });
    const status = { yes: "active", no: "rejected", waiting: "pending_guardian_approval" }[answer];
    await Models.TeenRegistration.create({ origin, reference: `TR-TEST-${++refs}`, idempotencyKey: `k${refs}`, status, teen: people[first], guardian: guardian._id, activatedAt: answer === "yes" ? new Date() : undefined, history: [{ status, at: new Date(), by: "system" }] });
}
const withdraw = (first) => Models.TeenRegistration.updateMany({ teen: people[first] }, { $set: { status: "suspended" } });

before(async () => {
    try {
        await mongoose.connect(`${BASE}/${DB}`, { serverSelectionTimeoutMS: 1500 });
        up = true;
    } catch {
        return;
    }
    Models = await import("../app/model/index.js");
    await Promise.all(Object.values(Models).map((m) => m.init?.().then(() => m.createIndexes()).catch(() => {})));
    ({ generate } = await import("../app/utils/token.js"));
    const { isAuthenticated } = await import("../app/utils/index.js");
    const { default: adminRouter } = await import("../app/admin/routes.js");
    const { default: meRouter } = await import("../app/routes/api/Me.js");
    adminToken = generate({ _id: String(await person("Ada", { role: "admin" })), origin: ORIGIN, role: "admin" });
    await person("Asha");
    await teen("Yes15", 15, "yes");
    await teen("Waits15", 15, "waiting");
    await teen("No15", 15, "no");
    await teen("Yes12", 12, "yes");
    await teen("Yes18", 18, "yes");
    await teen("Elsewhere15", 15, "yes", OTHER);
    const app = express();
    app.use(express.json(), cookieParser());
    app.use((req, _res, next) => { req.origin = ORIGIN; next(); });
    app.use("/api/v1/admin", adminRouter);
    app.use("/api/v1/me", isAuthenticated, meRouter);
    server = app.listen(0);
    url = `http://127.0.0.1:${server.address().port}/api/v1`;
});

after(async () => {
    if (!up) return;
    server?.close();
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
});

const send = (method, p, token, body, headers = {}) =>
    fetch(`${url}${p}`, { method, headers: { "content-type": "application/json", authorization: `Bearer ${token}`, ...headers }, body: body ? JSON.stringify(body) : undefined })
        .then(async (r) => ({ status: r.status, body: await r.json().catch(() => ({})) }));
const admin = (method, p, body) => send(method, `/admin${p}`, adminToken, body, { "x-madp-origin": ORIGIN });
const me = (first, more = {}) => generate({ _id: String(people[first]), origin: ORIGIN, ...more });
const UA = {
    android: "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0 Mobile Safari/537.36",
    androidTab: "Mozilla/5.0 (Linux; Android 15; SM-X910) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0 Safari/537.36",
    iphone: "Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Mobile/15E148 Safari/604.1",
    mac: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Safari/605.1.15",
    windows: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0 Safari/537.36",
    winTouch: "Mozilla/5.0 (Windows NT 10.0; Win64; x64; Tablet PC 2.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0 Safari/537.36",
    chromebook: "Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0 Safari/537.36",
    linux: "Mozilla/5.0 (X11; Linux x86_64; rv:146.0) Gecko/20100101 Firefox/146.0",
};

test("discovery declares the 1.24.0 features, and 1.25.0", async () => {
    const { CONTRACT_VERSION, CAPABILITIES } = await import("../app/admin/contract.js");
    assert.equal(CONTRACT_VERSION, "1.27.0");
    for (const c of ["admin.teens.parents", "admin.partner_surveys.teens", "admin.members.device"]) assert.ok(CAPABILITIES.includes(c), c);
});

test("the kind of device and the system, from the request and the page's two hints", async () => {
    const { deviceOf } = await import("../app/member/device.js");
    const is = (ua, hints, kind, os) => assert.deepEqual(deviceOf(ua, hints), kind && { kind, os });
    is(UA.android, { touch: 5, battery: true }, "mobile", "Android");
    is(UA.androidTab, { touch: 5, battery: true }, "tablet", "Android");
    is(UA.iphone, { touch: 5 }, "mobile", "iOS");
    is(UA.mac, { touch: 5 }, "tablet", "iOS"); // an iPad says it is a Mac
    is(UA.mac, {}, "desktop", "macOS");
    is(UA.windows, { battery: true }, "laptop", "Windows");
    is(UA.windows, {}, "desktop", "Windows");
    is(UA.winTouch, { touch: 10, battery: true }, "laptop", "Windows");
    is(UA.chromebook, { battery: true }, "laptop", "ChromeOS");
    is(UA.linux, {}, "desktop", "Linux");
    is("", {}, null);
    is("Googlebot/2.1", {}, null);
});

test("a member's visit keeps the device; the list shows, filters and sorts it; nothing else of the browser is stored", async (t) => {
    if (!up) return t.skip("no MongoDB");
    const visit = (ua, body) => send("PUT", "/me/device", me("Asha"), body, { "user-agent": ua });
    const first = await visit(UA.windows, { touch: 0, battery: true });
    assert.equal(first.status, 200, JSON.stringify(first.body));
    assert.deepEqual(first.body.data, { saved: true });
    assert.deepEqual((await visit(UA.windows, { touch: 0, battery: false })).body.data, { saved: false }); // full charge: still the laptop
    const stored = await Models.User.collection.findOne({ _id: people.Asha });
    assert.deepEqual(Object.keys(stored.device).sort(), ["at", "kind", "os"]);
    assert.ok(stored.updatedAt > new Date(2026, 5, 1)); // so MADP's changes feed has it
    const items = async (q) => { const r = await admin("GET", `/members?${q}`); assert.equal(r.status, 200, JSON.stringify(r.body)); return r.body.data.items; };
    const row = (await items("device=laptop&os=Windows"));
    assert.deepEqual(row.map((m) => [m.id, m.device.kind, m.device.os]), [[String(people.Asha), "laptop", "Windows"]]);
    assert.equal((await items("device=mobile")).length, 0);
    assert.ok(!(await items("device=unknown")).some((m) => m.id === String(people.Asha)));
    assert.ok((await items("sort=device&dir=desc")).length > 0);
    assert.deepEqual((await visit(UA.android, {})).body.data, { saved: true }); // moved to the phone
    assert.equal((await items("device=mobile&os=Android")).length, 1);
});

test("parents: only of teens of 13 to 17 with an active permission, and only this brand", async (t) => {
    if (!up) return t.skip("no MongoDB");
    const r = await admin("GET", "/teens/parents?page=1&limit=50");
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.data.total, 1);
    const [p] = r.body.data.items;
    assert.equal(p.teenId, String(people.Yes15));
    assert.equal(p.email, "parent.yes15@example.invalid");
    assert.equal(p.firstName, "Parent");
    assert.ok(p.permissionAt);
    assert.equal(p.memberId, null);
    assert.deepEqual(Object.keys(p).sort(), ["country", "email", "firstName", "lastName", "memberId", "permissionAt", "relation", "surveys", "teenId", "timezone"]);
    // their own answer about surveys for themselves: null while left open, kept only when it is a clear yes or no
    assert.equal(p.surveys, null);
    const { parentSurveys } = await import("../app/teen/parentSurveys.js");
    for (const v of [undefined, null, "yes", 1, {}]) assert.equal(parentSurveys(v), null);
    for (const [v, answer] of [[true, "yes"], [false, "no"]]) {
        await Models.TeenGuardian.updateOne({ email: p.email }, { $set: { surveys: parentSurveys(v) } });
        const own = (await admin("GET", "/teens/parents")).body.data.items[0].surveys;
        assert.deepEqual(Object.keys(own).sort(), ["answer", "at"]);
        assert.equal(own.answer, answer);
    }
    assert.notEqual((await send("GET", "/admin/teens/parents", me("Asha"), undefined, { "x-madp-origin": ORIGIN })).status, 200);
});

test("a survey card for a teen: only marked as a teen survey, only with the parent's active permission", async (t) => {
    if (!up) return t.skip("no MongoDB");
    const card = async (key, first, more = {}) => {
        const r = await admin("POST", "/partner-surveys", { project: "s360-demo-teens", items: [{ key, memberId: String(people[first]), name: "School lunch", link: "https://survey.example.invalid/r/x", minutes: 5, points: 50, status: "open", ...more }] });
        assert.equal(r.status, 200, JSON.stringify(r.body));
        return r.body.data.results[0];
    };
    assert.equal((await card("t1", "Yes15")).reason, "teen_not_allowed"); // an adult survey never lands on a teen
    for (const who of ["Waits15", "No15", "Yes12", "Yes18"]) assert.equal((await card(`t-${who}`, who, { teen: true })).ok, false, who);
    assert.equal((await card("t2", "Asha", { teen: true })).reason, "not_a_teen");
    assert.deepEqual(await card("t3", "Yes15", { teen: true }), { key: "t3", ok: true, status: "open" });
    const partner = await import("../app/admin/partnerSurveys.js");
    const cards = await Models.PartnerSurvey.find({ user: people.Yes15 }).lean();
    assert.equal(cards.length, 1);
    // the parent takes the permission back: the card can't be opened any more
    await withdraw("Yes15");
    await assert.rejects(partner.start(ORIGIN, String(people.Yes15), `ps-${cards[0]._id}`), /closed/);
    assert.equal((await admin("GET", "/teens/parents")).body.data.total, 0);
    assert.equal((await card("t4", "Yes15", { teen: true })).ok, false);
});
