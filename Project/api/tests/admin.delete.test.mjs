// Panel admin API: soft delete, restore within 30 days and permanent delete (contract 1.3.0, admin.members.delete).
//
//   MONGO_URL=mongodb://127.0.0.1:27017/mfr_admin_delete_test node --test --test-force-exit tests/admin.delete.test.mjs
import test from "node:test";
import crypto from "node:crypto";
import assert from "node:assert/strict";
import dns from "node:dns";

dns.resolveMx = (domain, cb) => cb(null, [{ exchange: `mx.${domain}`, priority: 10 }]);
process.env.JWT_SECRET = process.env.JWT_SECRET || "test-secret";
const SECRET = "test-admin-secret-0123456789abcdef";
const MFR = "www.myfrequentrewards.com";
const MHO = "www.myhealthopinions.com";
process.env.MADP_ADMIN_API_SECRETS = `old-secret-not-used,${SECRET}`;
process.env.MADP_ADMIN_API_ORIGINS = `${MFR},${MHO}`;

const { default: mongoose } = await import("mongoose");
const { default: express } = await import("express");
const { default: cookieParser } = await import("cookie-parser");
const { default: appRoute } = await import("../app/routes/index.js");
const { setOrigin } = await import("../app/utils/index.js");
const { generate } = await import("../app/utils/token.js");
const { sign } = await import("../app/admin/auth.js");

await mongoose.connect(process.env.MONGO_URL || "mongodb://127.0.0.1:27017/mfr_admin_delete_test");
await mongoose.connection.db.dropDatabase();
// build the unique indexes before the first request (the "409 already exists" checks rely on them; dropping the
// database while the models' start-up index build runs could leave one missing for a moment)
const IndexModels = await import("../app/model/index.js");
await Promise.all(Object.values(IndexModels).map((m) => m.init?.().then(() => m.createIndexes()).catch(() => {})));

const app = express();
app.use([express.json({ type: (req) => !req.url.startsWith("/api/v1/admin/") && /json/i.test(req.headers["content-type"] || "") }), cookieParser(), setOrigin, appRoute]);
const server = await new Promise((r) => { const s = app.listen(0, "127.0.0.1", () => r(s)); });
const BASE = `http://127.0.0.1:${server.address().port}`;
const HOST = `127.0.0.1:${server.address().port}`;
const ACTOR = "11111111-2222-4333-8444-555555555555";

async function admin(method, path, body, { origin = MFR, secret = SECRET, ts = Math.floor(Date.now() / 1000), actor = ACTOR } = {}) {
    const raw = body ? JSON.stringify(body) : "";
    const nonce = crypto.randomBytes(16).toString("hex");
    const headers = {
        "content-type": "application/json",
        "x-madp-timestamp": String(ts),
        "x-madp-nonce": nonce,
        "x-madp-origin": origin,
        "x-madp-actor": actor,
        "x-madp-signature": sign(secret, { nonce, timestamp: String(ts), method, path, origin, actor, body: raw }),
    };
    const res = await fetch(`${BASE}${path}`, { method, headers, body: raw || undefined });
    let json = {};
    try { json = await res.json(); } catch { /* empty */ }
    return { status: res.status, json };
}

const db = mongoose.connection.db;
const now = new Date();
const monthsAgo = (m) => { const d = new Date(now); d.setUTCMonth(d.getUTCMonth() - m); return d; };
const base = (origin) => ({ origin, isActive: true, isDeleted: false, createdAt: new Date(), updatedAt: new Date() });
async function member(origin, first, mail, extra = {}) {
    const { insertedId } = await db.collection("User").insertOne({
        ...base(origin), name: { first, last: "Demo" }, mail, phone: "+15550001234", dob: new Date("1990-05-01"), gender: "Female",
        timezone: "America/New_York", category: "b2c", isVerified: { email: "verified" }, address: [{ tag: "home", country: "us", city: "boston" }],
        paymentMethod: { method: "paypal", details: { email: mail } }, ...extra,
    });
    return String(insertedId);
}
await db.collection("Category").insertMany([{ ...base(MFR), name: "b2c" }, { ...base(MFR), name: "b2b" }]);
const OTHER = "99999999-2222-4333-8444-555555555555";
const oid = (v) => new mongoose.Types.ObjectId(v);
const del = (id, body, opts) => admin("POST", `/api/v1/admin/members/${id}/delete`, body, opts);
const undel = (id, body, opts) => admin("POST", `/api/v1/admin/members/${id}/undelete`, body, opts);
const purge = (id, body, opts) => admin("POST", `/api/v1/admin/members/${id}/purge`, body, opts);

test("discovery declares admin.members.delete on contract 1.3.0", async () => {
    const r = await admin("GET", "/api/v1/contract");
    assert.ok(["1.11.0", "1.12.0", "1.14.0", "1.15.0", "1.16.0", "1.18.0", "1.19.0", "1.20.0", "1.21.0", "1.22.0", "1.23.0", "1.24.0", "1.25.0", "1.26.0"].includes(r.json.data.version));
    assert.ok(r.json.data.capabilities.includes("admin.members.delete"));
});

test("delete hides the member, blocks sign-in, and restore puts back the old status", async () => {
    const id = await member(HOST, "Dina", "dina@example.invalid", { memberStatus: "suspended" });
    process.env.MADP_ADMIN_API_ORIGINS = `${MFR},${MHO},${HOST}`;
    const o = { origin: HOST };
    assert.equal((await del(id, {}, o)).json.code, "reason_required");
    const d = await del(id, { reason: "Duplicate sign-up" }, o);
    assert.equal(d.status, 200);
    assert.equal(d.json.data.before.status, "suspended");
    assert.equal(d.json.data.after.status, "deleted");
    assert.ok(new Date(d.json.data.after.restoreUntil) > new Date(Date.now() + 29 * 864e5));
    assert.equal((await del(id, { reason: "Duplicate sign-up" }, o)).json.code, "already_deleted");
    const u = await db.collection("User").findOne({ _id: oid(id) });
    assert.equal(u.deletedBy, ACTOR);
    assert.equal(u.deletedFrom, "suspended");
    // hidden from the normal list, shown with status=deleted with the restore date
    const list = await admin("GET", "/api/v1/admin/members", null, o);
    assert.ok(!list.json.data.items.some((m) => m.id === id));
    const gone = await admin("GET", "/api/v1/admin/members?status=deleted", null, o);
    const row = gone.json.data.items.find((m) => m.id === id);
    assert.equal(row.status, "deleted");
    assert.ok(row.restoreUntil);
    // the member API refuses a deleted member
    const token = generate({ _id: id, origin: HOST });
    const me = await fetch(`${BASE}/api/v1/me`, { headers: { authorization: `Bearer ${token}` } });
    assert.equal(me.status, 401, "signed out at once");
    assert.equal((await me.json()).code, "account_deleted");
    const r = await undel(id, { reason: "Deleted by mistake" }, o);
    assert.deepEqual(r.json.data, { before: { status: "deleted" }, after: { status: "suspended" } });
    assert.equal((await undel(id, { reason: "Deleted by mistake" }, o)).json.code, "not_deleted");
    const back = await db.collection("User").findOne({ _id: oid(id) });
    assert.equal(back.deletedAt, undefined);
    process.env.MADP_ADMIN_API_ORIGINS = `${MFR},${MHO}`;
});

test("hold or deactivate (suspend) signs the member out; reactivate lets them back in (9 Dec 2026)", async () => {
    const id = await member(HOST, "Hana", "hana@example.invalid");
    process.env.MADP_ADMIN_API_ORIGINS = `${MFR},${MHO},${HOST}`;
    const o = { origin: HOST };
    const token = generate({ _id: id, origin: HOST });
    const me = () => fetch(`${BASE}/api/v1/me`, { headers: { authorization: `Bearer ${token}` } }).then(async (r) => ({ status: r.status, body: await r.json() }));
    assert.equal((await me()).status, 200);
    const s = await admin("POST", `/api/v1/admin/members/${id}/status`, { action: "suspend", reason: "Member asked for a break" }, o);
    assert.deepEqual(s.json.data, { before: { status: "active" }, after: { status: "suspended" } });
    const out = await me();
    assert.equal(out.status, 401);
    assert.equal(out.body.code, "account_inactive");
    await admin("POST", `/api/v1/admin/members/${id}/status`, { action: "reactivate", reason: "The 30 days are over" }, o);
    assert.equal((await me()).status, 200);
    process.env.MADP_ADMIN_API_ORIGINS = `${MFR},${MHO}`;
});

test("restore is refused after 30 days", async () => {
    const id = await member(MFR, "Eli", "eli@example.invalid");
    await del(id, { reason: "Duplicate sign-up" });
    await db.collection("User").updateOne({ _id: oid(id) }, { $set: { deletedAt: new Date(Date.now() - 31 * 864e5) } });
    const r = await undel(id, { reason: "Too late now" });
    assert.equal(r.status, 409);
    assert.equal(r.json.code, "restore_window_over");
});

test("a deleted member drops out of duplicate searches", async () => {
    const a = await member(MFR, "Fay", "fay@example.invalid");
    const b = await member(MFR, "Fay", "fay+2@example.invalid");
    const groups = async () => (await admin("GET", "/api/v1/admin/members/duplicates?by=email")).json.data.items.filter((g) => g.members.some((m) => m.id === a));
    assert.equal((await groups()).length, 1);
    await del(b, { reason: "Duplicate sign-up" });
    assert.equal((await groups()).length, 0);
});

test("permanent delete: only deleted members, a second admin, and it leaves tombstones", async () => {
    const id = await member(MFR, "Gus", "gus@example.invalid");
    await db.collection("Answer").insertOne({ ...base(MFR), user: id, question: "q1", answer: ["x"] });
    await db.collection("Reward").insertOne({ ...base(MFR), user: oid(id), category: "survey", points: 10 });
    assert.equal((await purge(id, { reason: "Remove for good" })).json.code, "not_deleted");
    await del(id, { reason: "Duplicate sign-up" });
    const same = await purge(id, { reason: "Remove for good" });
    assert.equal(same.status, 409);
    assert.equal(same.json.code, "four_eyes");
    const p = await purge(id, { reason: "Remove for good" }, { actor: OTHER });
    assert.equal(p.status, 200);
    assert.deepEqual(p.json.data.after, { status: "purged" });
    assert.equal(await db.collection("User").countDocuments({ _id: oid(id) }), 0);
    assert.equal(await db.collection("Answer").countDocuments({ user: id }), 0);
    assert.equal(await db.collection("Reward").countDocuments({ user: oid(id) }), 1, "the ledger keeps the id for accounting");
    const t = await db.collection("Tombstone").find({ user: id, origin: MFR }).toArray();
    assert.deepEqual(t.map((x) => x.kind).sort(), ["answers", "member"]);
    assert.equal((await undel(id, { reason: "Gone for good" })).status, 404);
});

test.after(async () => {
    server.close();
    await mongoose.disconnect();
});
