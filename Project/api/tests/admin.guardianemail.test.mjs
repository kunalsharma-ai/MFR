// Panel admin API, contract 1.14.0 (admin.teens.guardian_address): change the parent or guardian's e-mail on a teen
// registration still waiting for them, with a reason, and send the fresh invitation to the new address.
//
//   MONGO_URL=mongodb://127.0.0.1:27017/mfr_admin_guardianemail node --test --test-force-exit tests/admin.guardianemail.test.mjs
import test from "node:test";
import crypto from "node:crypto";
import assert from "node:assert/strict";
import dns from "node:dns";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

dns.resolveMx = (domain, cb) => cb(null, [{ exchange: `mx.${domain}`, priority: 10 }]);
process.env.JWT_SECRET = process.env.JWT_SECRET || "test-secret";
const OUTBOX = fs.mkdtempSync(path.join(os.tmpdir(), "guardianemail-outbox-"));
process.env.TEEN_MAIL_OUTBOX = OUTBOX;
process.env.PUBLIC_SITE_URL = "https://www.myfrequentrewards.com";
const SECRET = "test-admin-secret-0123456789abcdef";
const MHO = "www.myhealthopinions.com";
process.env.MADP_ADMIN_API_SECRETS = SECRET;

const { default: mongoose } = await import("mongoose");
const { default: express } = await import("express");
const { default: cookieParser } = await import("cookie-parser");
const { default: appRoute } = await import("../app/routes/index.js");
const { setOrigin } = await import("../app/utils/index.js");
const { sign } = await import("../app/admin/auth.js");
const { generate } = await import("../app/utils/token.js");
const Adult = await import("../app/teen/adult.js");
const { forget } = await import("../app/engagement/switches.js");
const Models = await import("../app/model/index.js");

await mongoose.connect(process.env.MONGO_URL || "mongodb://127.0.0.1:27017/mfr_admin_guardianemail");
await mongoose.connection.db.dropDatabase();
// build the unique indexes before the first request (the "409 already exists" checks rely on them; dropping the
// database while the models' start-up index build runs could leave one missing for a moment)
const IndexModels = await import("../app/model/index.js");
await Promise.all(Object.values(IndexModels).map((m) => m.init?.().then(() => m.createIndexes()).catch(() => {})));
const app = express();
app.use([express.json({ type: (req) => !req.url.startsWith("/api/v1/admin/") && /json/i.test(req.headers["content-type"] || "") }), cookieParser(), setOrigin, appRoute]);
const server = await new Promise((r) => { const s = app.listen(0, "127.0.0.1", () => r(s)); });
const BASE = `http://127.0.0.1:${server.address().port}`;
const MFR = `127.0.0.1:${server.address().port}`;
process.env.MADP_ADMIN_API_ORIGINS = `${MFR},${MHO}`;
const ALICE = "11111111-2222-4333-8444-555555555555";
const V1 = "/api/v1/admin";

async function admin(method, p, body, { origin = MFR } = {}) {
    const raw = body ? JSON.stringify(body) : "";
    const ts = String(Math.floor(Date.now() / 1000));
    const nonce = crypto.randomBytes(16).toString("hex");
    const res = await fetch(`${BASE}${p}`, { method, body: raw || undefined, headers: { "content-type": "application/json", "x-madp-timestamp": ts, "x-madp-origin": origin, "x-madp-actor": ALICE, "x-madp-nonce": nonce, "x-madp-signature": sign(SECRET, { nonce, timestamp: ts, method, path: p, origin, actor: ALICE, body: raw }) } });
    return { status: res.status, json: await res.json().catch(() => ({})) };
}
const yearsAgo = (y) => { const d = new Date(); d.setUTCFullYear(d.getUTCFullYear() - y); return d; };
let n = 0;
async function registration(origin, status, first) {
    n += 1;
    const db = mongoose.connection.db;
    const { insertedId } = await db.collection("User").insertOne({ origin, isActive: true, isDeleted: false, createdAt: new Date(), updatedAt: new Date(), name: { first, last: "Demo" }, mail: `${first.toLowerCase()}@example.invalid`, dob: yearsAgo(15), gender: "Female", category: "b2c-minor", registrationStatus: status });
    const teen = { _id: insertedId };
    const guardian = await Models.TeenGuardian.create({ origin, relation: "mother", email: `parent.${first.toLowerCase()}@example.invalid`, name: { first: "Parent", last: "Demo" } });
    return Models.TeenRegistration.create({ origin, reference: `TR-TEST-${String(n).padStart(4, "0")}`, idempotencyKey: `k${n}`, status, teen: teen._id, guardian: guardian._id, history: [{ status, at: new Date(), by: "system" }] });
}
const pending = await registration(MFR, "pending_guardian_approval", "Goodluck");
const expired = await registration(MFR, "expired", "Esha");
const answered = await registration(MFR, "pending_onboarding", "Riya");
const other = await registration(MHO, "pending_guardian_approval", "Mona");
const URL_OF = (reg) => `${V1}/teens/registrations/${reg._id}/guardian-email`;
const sentTo = (reg) => fs.readdirSync(OUTBOX).filter((f) => f.includes(reg.reference) && f.includes("guardian-invite")).map((f) => JSON.parse(fs.readFileSync(path.join(OUTBOX, f), "utf-8")).to);
const switchMail = async (on) => { await admin("PUT", `${V1}/switches/email_admin_actions`, { on, reason: "Testing guardian e-mail" }); forget(); };

test("discovery declares admin.teens.guardian_address on contract 1.14.0", async () => {
    const r = await admin("GET", "/api/v1/contract");
    assert.ok(["1.14.0", "1.15.0", "1.16.0", "1.18.0", "1.19.0", "1.20.0", "1.21.0", "1.22.0", "1.23.0", "1.24.0", "1.25.0", "1.27.0"].includes(r.json.data.version));
    assert.ok(r.json.data.capabilities.includes("admin.teens.guardian_address"));
});

test("refuses without a reason, a bad address, the teen's own address, the same address", async () => {
    assert.equal((await admin("PUT", URL_OF(pending), { email: "father@example.invalid" })).json.code, "reason_required");
    assert.equal((await admin("PUT", URL_OF(pending), { email: "not-an-email", reason: "Teen typed it wrong" })).status, 422);
    const own = await admin("PUT", URL_OF(pending), { email: "goodluck@example.invalid", reason: "Teen typed it wrong" });
    assert.equal(own.status, 422);
    assert.equal(own.json.code, "guardian_own_email");
    const same = await admin("PUT", URL_OF(pending), { email: "Parent.Goodluck@example.invalid", reason: "Teen typed it wrong" });
    assert.equal(same.status, 409);
    assert.equal(same.json.code, "unchanged");
});

test("refuses once somebody answered the invitation, and another brand's registration", async () => {
    const r = await admin("PUT", URL_OF(answered), { email: "father.riya@example.invalid", reason: "Teen typed it wrong" });
    assert.equal(r.status, 409);
    assert.equal(r.json.code, "bad_state");
    assert.equal((await admin("PUT", URL_OF(other), { email: "x.mona@example.invalid", reason: "Teen typed it wrong" })).status, 404);
    assert.equal((await Models.TeenGuardian.findById(answered.guardian).lean()).email, "parent.riya@example.invalid");
});

test("switch on: the address changes, old links stop, the invitation goes to the new address", async () => {
    await switchMail(true);
    const oldLink = await Models.TeenToken.create({ hash: crypto.randomBytes(32).toString("hex"), purpose: "guardian", registration: pending._id, expiresAt: new Date(Date.now() + 86400000), origin: MFR });
    await Models.TeenGuardian.updateOne({ _id: pending.guardian }, { $set: { "verification.emailVerifiedAt": new Date() } });
    const r = await admin("PUT", URL_OF(pending), { email: " Father.Goodluck@Example.invalid ", reason: "Teen typed his father's e-mail wrong", ticket_no: "T-1001" });
    assert.equal(r.status, 200, JSON.stringify(r.json));
    const d = r.json.data;
    assert.equal(d.status, "pending_guardian_approval");
    assert.equal(d.linkSent, true);
    assert.equal(d.linkReason, null);
    assert.ok(!d.after.email.includes("father.goodluck"), "the answer is masked");
    const g = await Models.TeenGuardian.findById(pending.guardian).lean();
    assert.equal(g.email, "father.goodluck@example.invalid");
    assert.equal(g.verification?.emailVerifiedAt ?? null, null, "the new inbox must be confirmed again");
    assert.ok((await Models.TeenToken.findById(oldLink._id).lean()).revokedAt, "the old link stops working");
    assert.deepEqual(sentTo(pending), ["father.goodluck@example.invalid"]);
    const reg = await Models.TeenRegistration.findById(pending._id).lean();
    assert.ok(reg.history.some((h) => /^guardian e-mail changed from .* to .*: Teen typed his father's e-mail wrong \[ticket T-1001\] \(madp:/.test(h.note || "")));
    assert.ok(!reg.history.some((h) => (h.note || "").includes("father.goodluck@")), "the history keeps masked addresses only");
    await switchMail(false);
});

test("switch off: the address still changes, nothing is sent, old links stop; an expired one stays expired", async () => {
    const before = sentTo(expired).length;
    const r = await admin("PUT", URL_OF(expired), { email: "mother.esha@example.invalid", reason: "Wrong address at sign-up" });
    assert.equal(r.status, 200, JSON.stringify(r.json));
    assert.equal(r.json.data.linkSent, false);
    assert.equal(r.json.data.linkReason, "email_off");
    assert.equal(r.json.data.status, "expired");
    assert.ok(r.json.data.actions.includes("renew"));
    assert.equal(sentTo(expired).length, before);
    assert.equal((await Models.TeenGuardian.findById(expired.guardian).lean()).email, "mother.esha@example.invalid");
    // Renew then sends the invitation to the new address
    const renew = await admin("POST", `${V1}/teens/registrations/${expired._id}/renew`, { reason: "Send the new link" });
    assert.equal(renew.status, 200, JSON.stringify(renew.json));
    assert.deepEqual(sentTo(expired), ["mother.esha@example.invalid"]);
});

test.after(async () => { server.close(); await mongoose.disconnect(); });
