// Quality score settings from MADP (contract 1.7.0, admin.quality_settings): GET/PUT on the signed admin API, and the
// numbers this panel then uses: tiers, review limit, score cap and starting score, and the points a completed survey
// or profile adds (member/profileCredit.js). Needs MongoDB on 127.0.0.1:27017 (or MONGO_URL).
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

await mongoose.connect(process.env.MONGO_URL || "mongodb://127.0.0.1:27017/mfr_quality_settings_test");
await mongoose.connection.db.dropDatabase();
const models = await import("../app/model/index.js");
await Promise.all(Object.values(models).map((m) => m.init?.().then(() => m.createIndexes()).catch(() => {})));

const app = express();
app.use([express.json({ type: (req) => !req.url.startsWith("/api/v1/admin/") && /json/i.test(req.headers["content-type"] || "") }), cookieParser(), setOrigin, appRoute]);
const server = await new Promise((r) => { const s = app.listen(0, "127.0.0.1", () => r(s)); });
const BASE = `http://127.0.0.1:${server.address().port}`;
const ACTOR = "11111111-2222-4333-8444-555555555555";

async function admin(method, path, body, { origin = MFR } = {}) {
    const raw = body ? JSON.stringify(body) : "";
    const ts = String(Math.floor(Date.now() / 1000));
    const nonce = crypto.randomBytes(16).toString("hex");
    const headers = {
        "content-type": "application/json", "x-madp-timestamp": ts, "x-madp-nonce": nonce, "x-madp-origin": origin, "x-madp-actor": ACTOR,
        "x-madp-signature": sign(SECRET, { nonce, timestamp: ts, method, path, origin, actor: ACTOR, body: raw }),
    };
    const res = await fetch(`${BASE}${path}`, { method, headers, body: raw || undefined });
    let json = {};
    try { json = await res.json(); } catch { /* empty */ }
    return { status: res.status, json };
}

const db = mongoose.connection.db;
const base = (origin) => ({ origin, isActive: true, isDeleted: false, createdAt: new Date(), updatedAt: new Date() });
const { insertedId: mina } = await db.collection("User").insertOne({ ...base(MFR), name: { first: "Mina" }, mail: "mina@example.invalid", category: "b2c", qualityScore: 150, qualityCredited: [] });
const NEXT = {
    scale: 300, startScore: 120, perProfile: 3, perSurvey: 2,
    tiers: [{ key: "bronze", label: "Bronze", min: 0 }, { key: "silver", label: "Silver", min: 100 }, { key: "gold", label: "Gold", min: 200 }],
};

test("built-in values until MADP sets them: +1 per profile and per survey, 0-200, start 100", async () => {
    const g = await admin("GET", "/api/v1/admin/quality/settings");
    assert.equal(g.status, 200);
    assert.equal(g.json.data.setByMadp, false);
    assert.deepEqual([g.json.data.scale, g.json.data.startScore, g.json.data.perProfile, g.json.data.perSurvey], [200, 100, 1, 1]);
    assert.deepEqual(g.json.data.tiers.map((t) => t.min), [0, 90, 120, 160]);
});

test("MADP sets the settings; tiers, review and score changes follow them; the other brand keeps its own", async () => {
    assert.equal((await admin("PUT", "/api/v1/admin/quality/settings", NEXT)).status, 400, "needs a reason");
    assert.equal((await admin("PUT", "/api/v1/admin/quality/settings", { ...NEXT, tiers: [{ key: "a", label: "A", min: 5 }], reason: "Bad tiers" })).status, 400);
    const p = await admin("PUT", "/api/v1/admin/quality/settings", { ...NEXT, reason: "Bigger scale, approved in MADP", approvedBy: "admin-b" });
    assert.equal(p.status, 200, JSON.stringify(p.json));
    assert.equal(p.json.data.before.scale, 200);
    assert.deepEqual(p.json.data.after, NEXT);
    const t = await admin("GET", "/api/v1/admin/quality/tiers");
    assert.deepEqual(t.json.data, { scale: 300, default: 120, tiers: NEXT.tiers });
    const r = await admin("GET", "/api/v1/admin/quality/review?below=250");
    assert.equal(r.status, 200);
    assert.equal(r.json.data.rows.find((x) => x.member === String(mina)).tier, "silver");
    const ch = await admin("POST", `/api/v1/admin/members/${mina}/quality`, { rule: "restore", delta: 250, note: "checked by hand" });
    assert.equal(ch.json.data.after.score, 300, "capped at the new scale");
    assert.equal((await admin("GET", "/api/v1/admin/quality/settings", undefined, { origin: MHO })).json.data.scale, 200);
});

test("a completed survey adds perSurvey once; a new member starts at the starting score", async () => {
    await db.collection("User").updateOne({ _id: mina }, { $set: { qualityScore: 150 } });
    await db.collection("Response").insertOne({ ...base(MFR), user: mina, survey: { slug: "brand-study", name: "Brand study" }, status: "complete", points: 100 });
    const { settleProfilesFor } = await import("../app/member/profileCredit.js");
    await settleProfilesFor({ _id: String(mina) }, MFR);
    assert.equal((await db.collection("User").findOne({ _id: mina })).qualityScore, 152);
    await new Promise((r) => setTimeout(r, 3100)); // settle runs at most every 3 seconds per member
    await settleProfilesFor({ _id: String(mina) }, MFR);
    assert.equal((await db.collection("User").findOne({ _id: mina })).qualityScore, 152, "never twice");
    const ev = await db.collection("QualityEvent").findOne({ user: mina, rule: "survey_complete" });
    assert.equal(ev.delta, 2);

    const u = new models.User({ origin: MFR, name: { first: "New" }, mail: "new.member@example.invalid", category: "b2c" });
    await u.validate().catch(() => {});
    assert.equal(u.qualityScore, 120);
    const o = new models.User({ origin: MHO, name: { first: "Else" }, mail: "else@example.invalid", category: "b2c" });
    await o.validate().catch(() => {});
    assert.equal(o.qualityScore, 100);
});

test.after(async () => {
    server.close();
    await mongoose.connection.db.dropDatabase();
    await mongoose.disconnect();
});
