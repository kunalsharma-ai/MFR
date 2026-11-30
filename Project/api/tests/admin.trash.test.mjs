// Panel admin API: Archive of console content: delete, restore within 30 days and permanent delete (admin.trash).
//
//   MONGO_URL=mongodb://127.0.0.1:27017/mfr_admin_trash_test node --test --test-force-exit tests/admin.trash.test.mjs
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

await mongoose.connect(process.env.MONGO_URL || "mongodb://127.0.0.1:27017/mfr_admin_trash_test");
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
const T = (kind, id, step, body, opts) => admin("POST", `/api/v1/admin/trash/${kind}/${id}/${step}`, body, opts);
async function make(coll, doc) {
    const { insertedId } = await db.collection(coll).insertOne({ ...base(MFR), ...doc });
    return String(insertedId);
}

test("discovery declares admin.trash", async () => {
    const r = await admin("GET", "/api/v1/contract");
    assert.ok(r.json.data.capabilities.includes("admin.trash"));
});

test("an audience goes to the Archive, hides from the list, and comes back", async () => {
    const id = await make("Audience", { name: "Delhi gamers", filter: {} });
    assert.equal((await T("audience", id, "delete", {})).json.code, "reason_required");
    const d = await T("audience", id, "delete", { reason: "Not used any more" });
    assert.equal(d.status, 200);
    assert.equal(d.json.data.label, "Delhi gamers");
    const listed = (await admin("GET", "/api/v1/admin/audiences")).json.data;
    assert.ok(Array.isArray(listed) && !listed.some((a) => a.id === id));
    const t = await admin("GET", "/api/v1/admin/trash");
    const row = t.json.data.find((x) => x.id === id);
    assert.equal(row.kind, "audience");
    assert.equal(row.deletedBy, ACTOR);
    assert.equal(row.reason, "Not used any more");
    assert.ok(row.restoreUntil);
    const r = await T("audience", id, "restore", { reason: "Needed after all" });
    assert.ok((await admin("GET", "/api/v1/admin/audiences")).json.data.some((a) => a.id === id));
    assert.deepEqual(r.json.data.after, { deleted: false });
    const back = await db.collection("Audience").findOne({ _id: oid(id) });
    assert.equal(back.isDeleted, false);
    assert.equal(back.isActive, true);
    assert.equal(back.trash, undefined);
});

test("guards: a live survey, a sent message and a drawn draw cannot be deleted", async () => {
    const live = await make("Survey", { name: "Live one", slug: "trash-live", status: "active" });
    assert.equal((await T("survey", live, "delete", { reason: "Try deleting" })).json.code, "cannot_delete");
    const sent = await make("AdminMessage", { title: "Hello", status: "sent" });
    assert.equal((await T("message", sent, "delete", { reason: "Try deleting" })).json.code, "cannot_delete");
    const drawn = await make("PrizeDraw", { title: "Nov draw", month: "2026-11", status: "drawn" });
    assert.equal((await T("draw", drawn, "delete", { reason: "Try deleting" })).json.code, "cannot_delete");
    assert.equal((await T("planet", live, "delete", { reason: "Try deleting" })).json.code, "invalid_value");
});

test("restore is refused after 30 days; permanent delete needs a second admin", async () => {
    const id = await make("HelpArticle", { title: "Old FAQ", slug: "old-faq", status: "published" });
    await T("help", id, "delete", { reason: "Out of date" });
    assert.equal((await T("help", id, "purge", { reason: "Remove for good" })).json.code, "four_eyes");
    await db.collection("HelpArticle").updateOne({ _id: oid(id) }, { $set: { "trash.at": new Date(Date.now() - 31 * 864e5) } });
    assert.equal((await T("help", id, "restore", { reason: "Too late now" })).json.code, "restore_window_over");
    const p = await T("help", id, "purge", { reason: "Remove for good" }, { actor: OTHER });
    assert.equal(p.status, 200);
    assert.equal(await db.collection("HelpArticle").countDocuments({ _id: oid(id) }), 0);
    const live = await make("Story", { title: "Live story" });
    assert.equal((await T("story", live, "purge", { reason: "Remove for good" }, { actor: OTHER })).json.code, "not_deleted");
});

test("a deleted reward item disappears from the member catalogue", async () => {
    const id = await make("CatalogueItem", { key: "trash-gift", title: "Gift", kind: "cash", points: 500, value: 5, currency: "USD" });
    await T("reward", id, "delete", { reason: "Supplier stopped" });
    const it = await db.collection("CatalogueItem").findOne({ _id: oid(id) });
    assert.equal(it.isActive, false);
    assert.equal(it.isDeleted, true);
});

test.after(async () => {
    server.close();
    await mongoose.disconnect();
});
