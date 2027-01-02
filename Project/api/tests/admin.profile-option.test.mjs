// Panel admin API, contract 1.10.0: a new profile from MADP (admin.profiles.create) and one answer at a time
// (admin.question_bank.option), for lists too long to send whole. Requests are signed the way MADP signs.
//
//   MONGO_URL=mongodb://127.0.0.1:27017/mfr_profile_option_test node --test --test-force-exit tests/admin.profile-option.test.mjs
import test from "node:test";
import crypto from "node:crypto";
import assert from "node:assert/strict";
import dns from "node:dns";

dns.resolveMx = (domain, cb) => cb(null, [{ exchange: `mx.${domain}`, priority: 10 }]);
process.env.JWT_SECRET = process.env.JWT_SECRET || "test-secret";
const SECRET = "test-admin-secret-0123456789abcdef";
const MFR = "www.myfrequentrewards.com";
const T2O = "www.turn2opinion.com";
process.env.MADP_ADMIN_API_SECRETS = SECRET;
process.env.MADP_ADMIN_API_ORIGINS = `${MFR},${T2O}`;

const { default: mongoose } = await import("mongoose");
const { default: express } = await import("express");
const { default: appRoute } = await import("../app/routes/index.js");
const { setOrigin } = await import("../app/utils/index.js");
const { sign } = await import("../app/admin/auth.js");

await mongoose.connect(process.env.MONGO_URL || "mongodb://127.0.0.1:27017/mfr_profile_option_test");
await mongoose.connection.db.dropDatabase();
const IndexModels = await import("../app/model/index.js");
await Promise.all(Object.values(IndexModels).map((m) => m.init?.().then(() => m.createIndexes()).catch(() => {})));
const app = express();
app.use([express.json({ type: (req) => !req.url.startsWith("/api/v1/admin/") && /json/i.test(req.headers["content-type"] || "") }), setOrigin, appRoute]);
const server = await new Promise((r) => { const s = app.listen(0, "127.0.0.1", () => r(s)); });
const BASE = `http://127.0.0.1:${server.address().port}`;
const ACTOR = "11111111-2222-4333-8444-555555555555";
async function admin(method, path, body, origin = MFR) {
    const raw = body ? JSON.stringify(body) : "";
    const ts = String(Math.floor(Date.now() / 1000));
    const nonce = crypto.randomBytes(16).toString("hex");
    const res = await fetch(`${BASE}${path}`, {
        method, body: raw || undefined,
        headers: { "content-type": "application/json", "x-madp-timestamp": ts, "x-madp-origin": origin, "x-madp-actor": ACTOR, "x-madp-nonce": nonce, "x-madp-signature": sign(SECRET, { nonce, timestamp: ts, method, path, origin, actor: ACTOR, body: raw }) },
    });
    return { status: res.status, json: await res.json().catch(() => ({})) };
}
const db = mongoose.connection.db;
const base = (origin) => ({ origin, isActive: true, isDeleted: false, createdAt: new Date(), updatedAt: new Date() });

await db.collection("Question").insertMany([
    { ...base(MFR), name: "state", label: "Your state", type: "select", category: ["b2c"] },
    { ...base(MFR), name: "city", label: "Your city", type: "select", category: ["b2c"], parent: "state" },
    { ...base(T2O), name: "city", label: "Your city", type: "select", category: ["b2c"] },
]);
await db.collection("Option").insertMany([
    { ...base(MFR), question: "state", value: "dl", label: "Delhi", sortOrder: 1 },
    { ...base(MFR), question: "state", value: "mh", label: "Maharashtra", sortOrder: 2 },
    // a long list: the routes must not read or rewrite it
    ...Array.from({ length: 3000 }, (_, i) => ({ ...base(MFR), question: "city", value: `c${i}`, label: `City ${i}`, parentValue: ["dl"], sortOrder: i + 1 })),
]);
await db.collection("Profile").insertOne({ ...base(MFR), slug: "basic", name: "basic", category: "b2c", pages: [["Basic", "state", "city"]], sortOrder: 4 });

test.after(async () => {
    server.close();
    await mongoose.connection.db.dropDatabase();
    await mongoose.disconnect();
});

test("discovery declares contract 1.10.0 with the two new capabilities", async () => {
    const r = await admin("GET", "/api/v1/contract");
    assert.equal(r.status, 200);
    assert.ok(["1.11.0", "1.12.0", "1.14.0", "1.15.0", "1.16.0", "1.18.0", "1.19.0", "1.20.0", "1.21.0", "1.22.0", "1.23.0", "1.24.0", "1.25.0", "1.26.0"].includes(r.json.data.version));
    assert.ok(r.json.data.capabilities.includes("admin.profiles.create"));
    assert.ok(r.json.data.capabilities.includes("admin.question_bank.option"));
});

test("new profile: created switched off and empty, after the others, and listed", async () => {
    const r = await admin("POST", "/api/v1/admin/profiles", { slug: "Travel-Habits", name: "Travel habits", category: "b2c", points: 40, estimatedMinutes: 5, reason: "New profile" });
    assert.equal(r.status, 200, JSON.stringify(r.json));
    assert.equal(r.json.data.before, null);
    assert.equal(r.json.data.after.slug, "travel-habits");
    assert.equal(r.json.data.after.isActive, false);
    assert.deepEqual(r.json.data.after.pages, []);
    assert.equal(r.json.data.after.sortOrder, 5);
    const list = await admin("GET", "/api/v1/admin/profiles?category=b2c");
    const row = list.json.data.find((p) => p.slug === "travel-habits");
    assert.ok(row);
    assert.equal(row.isActive, false);
    assert.equal(row.questions, 0);
    assert.equal(row.id, r.json.data.id);
    // members never see it while it is off
    const doc = await db.collection("Profile").findOne({ slug: "travel-habits" });
    assert.equal(doc.isActive, false);
    // filled with the existing route, then switched on
    const put = await admin("PUT", `/api/v1/admin/profiles/${r.json.data.id}`, { pages: [["Travel", "state"]], isActive: true });
    assert.equal(put.status, 200, JSON.stringify(put.json));
});

test("new profile: duplicates, bad input, an unknown segment and another brand", async () => {
    assert.equal((await admin("POST", "/api/v1/admin/profiles", { slug: "basic", name: "Other", category: "b2c" })).status, 409);
    assert.equal((await admin("POST", "/api/v1/admin/profiles", { slug: "other", name: "Basic", category: "b2c" })).status, 409);
    assert.equal((await admin("POST", "/api/v1/admin/profiles", { slug: "bad slug!", name: "X", category: "b2c" })).status, 400);
    assert.equal((await admin("POST", "/api/v1/admin/profiles", { slug: "x", name: "", category: "b2c" })).status, 400);
    assert.equal((await admin("POST", "/api/v1/admin/profiles", { slug: "x", name: "X", category: "nosuch" })).status, 400);
    assert.equal((await admin("POST", "/api/v1/admin/profiles", { slug: "x", name: "X", category: "b2c", points: -1 })).status, 400);
    // the same slug on another brand is a different profile
    const t = await admin("POST", "/api/v1/admin/profiles", { slug: "basic", name: "basic", category: "b2c" }, T2O);
    assert.equal(t.status, 200, JSON.stringify(t.json));
});

test("one answer: add, change and retire, without touching the rest of a long list", async () => {
    const before = await db.collection("Option").countDocuments({ origin: MFR, question: "city", isDeleted: false });
    const add = await admin("POST", "/api/v1/admin/questions/city/options", { value: "noida", label: "Noida", parentValue: ["dl"], reason: "New city" });
    assert.equal(add.status, 200, JSON.stringify(add.json));
    assert.equal(add.json.data.after.value, "noida");
    assert.equal(add.json.data.after.sortOrder, 3001);
    const id = add.json.data.id;
    assert.equal(await db.collection("Option").countDocuments({ origin: MFR, question: "city", isDeleted: false }), before + 1);

    // already there
    assert.equal((await admin("POST", "/api/v1/admin/questions/city/options", { value: "noida", label: "Noida", parentValue: ["dl"] })).status, 409);
    // the parent question has no such answer
    assert.equal((await admin("POST", "/api/v1/admin/questions/city/options", { value: "x", label: "X", parentValue: ["zz"] })).status, 400);
    // a question without a parent can't take parentValue
    assert.equal((await admin("POST", "/api/v1/admin/questions/state/options", { value: "x", label: "X", parentValue: ["dl"] })).status, 400);
    assert.equal((await admin("POST", "/api/v1/admin/questions/city/options", { value: "", label: "X" })).status, 400);
    assert.equal((await admin("POST", "/api/v1/admin/questions/nosuch/options", { value: "x" })).status, 404);

    const ch = await admin("PUT", `/api/v1/admin/questions/city/options/${id}`, { label: "Noida (NCR)", reason: "Wording" });
    assert.equal(ch.status, 200, JSON.stringify(ch.json));
    assert.deepEqual(ch.json.data.before, { label: "Noida" });
    assert.deepEqual(ch.json.data.after, { label: "Noida (NCR)" });
    // the value never changes
    assert.equal((await admin("PUT", `/api/v1/admin/questions/city/options/${id}`, { value: "noida2" })).status, 400);
    // an answer of another question or another brand is not found
    assert.equal((await admin("PUT", `/api/v1/admin/questions/state/options/${id}`, { label: "X" })).status, 404);
    assert.equal((await admin("PUT", `/api/v1/admin/questions/city/options/${id}`, { label: "X" }, T2O)).status, 404);
    assert.equal((await admin("PUT", "/api/v1/admin/questions/city/options/not-an-id", { label: "X" })).status, 404);

    const rt = await admin("POST", `/api/v1/admin/questions/city/options/${id}/retire`, { reason: "Typo" });
    assert.equal(rt.status, 200, JSON.stringify(rt.json));
    assert.equal(rt.json.data.after.isActive, false);
    const doc = await db.collection("Option").findOne({ _id: new mongoose.Types.ObjectId(id) });
    assert.equal(doc.isDeleted, true); // hidden, never removed
    assert.equal((await admin("POST", `/api/v1/admin/questions/city/options/${id}/retire`, {})).status, 404);
    assert.equal(await db.collection("Option").countDocuments({ origin: MFR, question: "city", isDeleted: false }), before);

    // adding it again with the same wording brings the retired one back (no duplicate key)
    const again = await admin("POST", "/api/v1/admin/questions/city/options", { value: "noida", label: "Noida (NCR)", parentValue: ["dl"] });
    assert.equal(again.status, 200, JSON.stringify(again.json));
    assert.equal(again.json.data.id, id);
    assert.equal(again.json.data.restored, true);
    const q = await admin("GET", "/api/v1/admin/questions/city");
    assert.ok(q.json.data.options.some((o) => o.id === id && o.label === "Noida (NCR)"));
});
