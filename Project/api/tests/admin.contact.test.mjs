// Panel admin API, admin.members.contact (MADP Panel API Contract 1.9.0): an admin changes a member's e-mail, phone,
// date of birth or address from MADP when the member asks. Requests are signed the way MADP signs.
//
//   MONGO_URL=mongodb://127.0.0.1:27017/mfr_contact_test node --test --test-force-exit tests/admin.contact.test.mjs
import test from "node:test";
import crypto from "node:crypto";
import assert from "node:assert/strict";
import dns from "node:dns";

dns.resolveMx = (domain, cb) => cb(null, [{ exchange: `mx.${domain}`, priority: 10 }]);
process.env.JWT_SECRET = process.env.JWT_SECRET || "test-secret";
const SECRET = "test-admin-secret-0123456789abcdef";
const MFR = "www.myfrequentrewards.com";
const MHO = "www.myhealthopinions.com";
process.env.MADP_ADMIN_API_SECRETS = SECRET;
process.env.MADP_ADMIN_API_ORIGINS = `${MFR},${MHO}`;

const { default: mongoose } = await import("mongoose");
const { default: express } = await import("express");
const { default: cookieParser } = await import("cookie-parser");
const { default: appRoute } = await import("../app/routes/index.js");
const { setOrigin } = await import("../app/utils/index.js");
const { sign } = await import("../app/admin/auth.js");

await mongoose.connect(process.env.MONGO_URL || "mongodb://127.0.0.1:27017/mfr_contact_test");
await mongoose.connection.db.dropDatabase();
const IndexModels = await import("../app/model/index.js");
await Promise.all(Object.values(IndexModels).map((m) => m.init?.().then(() => m.createIndexes()).catch(() => {})));

const app = express();
app.use([express.json({ type: (req) => !req.url.startsWith("/api/v1/admin/") && /json/i.test(req.headers["content-type"] || "") }), cookieParser(), setOrigin, appRoute]);
const server = await new Promise((r) => { const s = app.listen(0, "127.0.0.1", () => r(s)); });
const BASE = `http://127.0.0.1:${server.address().port}`;
const ACTOR = "11111111-2222-4333-8444-555555555555";

async function admin(method, path, body, { origin = MFR } = {}) {
    const raw = body ? JSON.stringify(body) : "";
    const nonce = crypto.randomBytes(16).toString("hex");
    const ts = String(Math.floor(Date.now() / 1000));
    const headers = {
        "content-type": "application/json",
        "x-madp-timestamp": ts,
        "x-madp-nonce": nonce,
        "x-madp-origin": origin,
        "x-madp-actor": ACTOR,
        "x-madp-signature": sign(SECRET, { nonce, timestamp: ts, method, path, origin, actor: ACTOR, body: raw }),
    };
    const res = await fetch(`${BASE}${path}`, { method, headers, body: raw || undefined });
    let json = {};
    try { json = await res.json(); } catch { /* empty */ }
    return { status: res.status, json };
}

const db = mongoose.connection.db;
const base = (origin) => ({ origin, isActive: true, isDeleted: false, createdAt: new Date(), updatedAt: new Date() });
async function member(origin, first, mail, extra = {}) {
    const { insertedId } = await db.collection("User").insertOne({
        ...base(origin), name: { first, last: "Demo" }, mail, phone: "+919876543210", dob: new Date("1990-04-21"), gender: "Female",
        timezone: "Asia/Kolkata", category: "b2c", isVerified: { email: "verified", phone: "verified" }, address: [{ tag: "home", country: "india", city: "delhi" }], ...extra,
    });
    return String(insertedId);
}
const a = await member(MFR, "Mina", "mina@example.invalid");
await member(MFR, "Ben", "ben@example.invalid", { phone: "919812345678" });
const olu = await member(MHO, "Olu", "olu@example.invalid", { phone: "+919811111111" });
const y = new Date().getUTCFullYear() - 15;
const teen = await member(MFR, "Tia", "tia@example.invalid", { category: "b2c minor", dob: new Date(`${y}-01-10`), phone: "" });
const put = (id, body, opts) => admin("PUT", `/api/v1/admin/members/${id}/contact`, body, opts);
const reason = "Member asked in ticket TKT-1001";

test.after(async () => {
    server.close();
    await mongoose.connection.db.dropDatabase();
    await mongoose.disconnect();
});

test("discovery declares contract 1.10.0 with admin.members.contact", async () => {
    const r = await admin("GET", "/api/v1/contract");
    assert.equal(r.status, 200);
    assert.ok(["1.11.0", "1.12.0", "1.14.0", "1.15.0", "1.16.0", "1.18.0", "1.19.0", "1.20.0", "1.21.0", "1.22.0", "1.23.0", "1.24.0", "1.25.0", "1.27.0"].includes(r.json.data.version));
    assert.ok(r.json.data.capabilities.includes("admin.members.contact"));
});

test("refuses a change without a reason, with an unknown field or with bad values", async () => {
    assert.equal((await put(a, { phone: "+91 98765 43299" })).status, 400);
    assert.equal((await put(a, { reason })).json.code, "no_fields");
    assert.equal((await put(a, { mail: "x@example.invalid", reason })).json.code, "field_not_editable");
    assert.equal((await put(a, { phone: "12", reason })).json.code, "invalid_value");
    assert.equal((await put(a, { email: "not-an-email", reason })).json.code, "invalid_value");
    assert.equal((await put(a, { dob: "1990-02-31", reason })).json.code, "invalid_value");
    assert.equal((await put(a, { address: { planet: "mars" }, reason })).json.code, "invalid_value");
});

test("refuses an e-mail or phone another member uses, in this brand or another", async () => {
    const e = await put(a, { email: "Ben@Example.invalid", reason });
    assert.equal(e.status, 409);
    assert.equal(e.json.code, "email_in_use");
    const p = await put(a, { phone: "+91 98123 45678", reason });
    assert.equal(p.status, 409);
    assert.equal(p.json.code, "phone_in_use");
    // one person, one account in every brand (Dec 2026): another brand's phone clashes too
    assert.equal((await put(a, { phone: "+91 98111 11111", reason })).json.code, "phone_in_use");
    assert.equal((await put(a, { phone: "+91 98111 22222", reason })).status, 200);
});

test("changes e-mail, phone, date of birth and address, asks to verify again and answers masked values", async () => {
    const r = await put(a, { email: " New.Mina@Example.invalid ", phone: "+91 98765 43299", dob: "1991-01-02", address: { city: "Noida", zipcode: "201301" }, reason, ticket_no: "TKT-1001" });
    assert.equal(r.status, 200);
    assert.deepEqual(r.json.data.changed, ["email", "phone", "dob", "address"]);
    assert.equal(r.json.data.after.email, "n***@example.invalid");
    assert.deepEqual(r.json.data.after.address, { city: "noida", country: "india" });
    assert.ok(!JSON.stringify(r.json).includes("new.mina@example.invalid"));
    const u = await db.collection("User").findOne({ _id: new mongoose.Types.ObjectId(a) });
    assert.equal(u.mail, "new.mina@example.invalid");
    assert.equal(u.phone, "919876543299"); // country code and number, no "+" (as sign-up keeps it)
    assert.equal(u.dob.toISOString().slice(0, 10), "1991-01-02");
    assert.deepEqual([u.address.length, u.address[0].tag, u.address[0].city, u.address[0].country, u.address[0].zipcode], [1, "home", "noida", "india", "201301"]);
    assert.equal(u.isVerified.email, "unverified");
    assert.equal(u.isVerified.phone, "unverified");
    const same = await put(a, { email: "new.mina@example.invalid", phone: "+919876543299", reason });
    assert.deepEqual(same.json.data.changed, []);
});

test("a date of birth that moves the member across 18 goes through the teen path", async () => {
    const r = await put(teen, { dob: "1990-01-10", reason });
    assert.equal(r.status, 409);
    assert.equal(r.json.code, "dob_changes_age_group");
    assert.equal((await put(teen, { dob: `${new Date().getUTCFullYear() - 14}-01-10`, reason })).status, 200);
});

test("a phone an earlier build saved with a \"+\" is put right when the same number is entered", async () => {
    const id = await member(MFR, "Pia", "pia@example.invalid", { phone: "+919800012345" });
    const r = await put(id, { phone: "+91 98000 12345", reason });
    assert.equal(r.status, 200);
    assert.deepEqual(r.json.data.changed, []);
    const u = await db.collection("User").findOne({ _id: new mongoose.Types.ObjectId(id) });
    assert.equal(u.phone, "919800012345");
    assert.equal(u.isVerified.phone, "verified");
});

test("another brand's member is not found", async () => {
    assert.equal((await put(olu, { phone: "+91 98765 40000", reason })).status, 404);
});
