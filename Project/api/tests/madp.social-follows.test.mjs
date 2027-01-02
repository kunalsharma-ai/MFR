// Members' social follow requests on MFR, and MADP's Social follows screen (Panel API Contract 1.11.0,
// admin.social_follows). Before this, MFR had no follow-social routes at all: the panel's /admin/socials page called
// them, nothing was saved and nothing could be approved.
//
//   MONGO_URL=mongodb://127.0.0.1:27017/mfr_social_follows node --test --test-force-exit tests/madp.social-follows.test.mjs
import test from "node:test";
import crypto from "node:crypto";
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import assert from "node:assert/strict";

process.env.JWT_SECRET = process.env.JWT_SECRET || "test-secret";
const SECRET = "test-admin-secret-0123456789abcdef";
const MFR = "www.myfrequentrewards.com", MHO = "www.myhealthopinions.com";
process.env.MADP_ADMIN_API_SECRETS = SECRET;
process.env.MADP_ADMIN_API_ORIGINS = `${MFR},${MHO}`;
const SHOTS = fs.mkdtempSync(path.join(os.tmpdir(), "mfr-shots-"));
process.env.MFR_SOCIAL_SHOTS = SHOTS;

const { default: mongoose } = await import("mongoose");
const { default: express } = await import("express");
const { default: cookieParser } = await import("cookie-parser");
const { default: fileUpload } = await import("express-fileupload");
const { default: appRoute } = await import("../app/routes/index.js");
const { setOrigin } = await import("../app/utils/index.js");
const { generate } = await import("../app/utils/token.js");
const { sign } = await import("../app/admin/auth.js");
const { CONTRACT_VERSION, CAPABILITIES } = await import("../app/admin/contract.js");

await mongoose.connect(process.env.MONGO_URL || "mongodb://127.0.0.1:27017/mfr_social_follows");
await mongoose.connection.db.dropDatabase();
const IndexModels = await import("../app/model/index.js");
await Promise.all(Object.values(IndexModels).map((m) => m.init?.().then(() => m.createIndexes()).catch(() => {})));
const app = express();
app.use([express.json({ type: (req) => !req.url.startsWith("/api/v1/admin/") && /json/i.test(req.headers["content-type"] || "") }), cookieParser(), fileUpload(), setOrigin, appRoute]);
const server = await new Promise((r) => { const s = app.listen(0, "127.0.0.1", () => r(s)); });
const PORT = server.address().port;
const BASE = `http://127.0.0.1:${PORT}`;
const ALICE = "11111111-2222-4333-8444-555555555555";
const V1 = "/api/v1/admin";
const PNG = Buffer.from("89504e470d0a1a0a0000000d49484452", "hex");
test.after(async () => { server.close(); await mongoose.connection.db.dropDatabase(); await mongoose.disconnect(); fs.rmSync(SHOTS, { recursive: true, force: true }); });

async function admin(method, p, body, origin = MFR) {
    const raw = body ? JSON.stringify(body) : "";
    const ts = String(Math.floor(Date.now() / 1000));
    const nonce = crypto.randomBytes(16).toString("hex");
    const res = await fetch(`${BASE}${p}`, { method, body: raw || undefined, headers: { "content-type": "application/json", "x-madp-timestamp": ts, "x-madp-origin": origin, "x-madp-actor": ALICE, "x-madp-nonce": nonce, "x-madp-signature": sign(SECRET, { nonce, timestamp: ts, method, path: p, origin, actor: ALICE, body: raw }) } });
    return { status: res.status, json: await res.json().catch(() => ({})) };
}
/** A call from the member site: the Host header is the brand (setOrigin), so it goes through node:http. */
async function site(id, method, p, { json, form } = {}) {
    let body = null, type = null;
    if (form) {
        const req = new Request("http://x/", { method: "POST", body: form });
        body = Buffer.from(await req.arrayBuffer());
        type = req.headers.get("content-type");
    } else if (json) { body = Buffer.from(JSON.stringify(json)); type = "application/json"; }
    return new Promise((resolve, reject) => {
        const headers = { host: MFR, ...(id ? { authorization: `Bearer ${generate({ _id: String(id), origin: MFR })}` } : {}), ...(type ? { "content-type": type, "content-length": body.length } : {}) };
        const r = http.request({ host: "127.0.0.1", port: PORT, method, path: p, headers }, (res) => {
            let s = ""; res.on("data", (c) => (s += c)); res.on("end", () => { let j = {}; try { j = JSON.parse(s); } catch { /* not json */ } resolve({ status: res.statusCode, json: j }); });
        });
        r.on("error", reject);
        if (body) r.write(body);
        r.end();
    });
}
const shot = (fields, file = { data: PNG, type: "image/png", name: "me.png" }) => {
    const fd = new FormData();
    for (const [k, v] of Object.entries(fields)) fd.append(k, v);
    if (file) fd.append("screenshot", new Blob([file.data], { type: file.type }), file.name);
    return fd;
};
const db = mongoose.connection.db;
const base = (origin) => ({ origin, isActive: true, isDeleted: false, createdAt: new Date(), updatedAt: new Date() });
const mk = async (origin, first, extra = {}) => (await db.collection("User").insertOne({ ...base(origin), name: { first, last: "Demo" }, mail: `${first.toLowerCase()}@example.invalid`, category: "b2c", ...extra })).insertedId;
const asha = await mk(MFR, "Asha");
const ravi = await mk(MFR, "Ravi");
const boss = await mk(MFR, "Boss", { role: "admin" });
const mhoMember = await mk(MHO, "Arjun");
await db.collection("SocialFollow").insertOne({ ...base(MHO), user: mhoMember, platform: "instagram", socialId: "@arjun", screenshot: "", status: "pending", points: 50 });

test("discovery declares 1.11.0 with admin.social_follows", () => {
    assert.ok(["1.11.0", "1.12.0", "1.14.0", "1.15.0", "1.16.0", "1.18.0", "1.19.0", "1.20.0", "1.21.0", "1.22.0", "1.23.0", "1.24.0", "1.25.0", "1.27.0"].includes(CONTRACT_VERSION));
    assert.ok(CAPABILITIES.includes("admin.social_follows"));
});

test("the site lists MFR's pages (built-in until an admin sets them), with the member's own status", async () => {
    const r = await site(null, "GET", "/api/v1/socials");
    assert.equal(r.status, 200, JSON.stringify(r.json));
    assert.deepEqual(r.json.data.map((p) => p.platform), ["Instagram", "Facebook", "LinkedIn", "YouTube", "Twitter"]);
    assert.ok(r.json.data.every((p) => p.url.startsWith("https://")));
});

let reqId;
test("a member sends a handle and a screenshot; it is saved pending, once per page", async () => {
    assert.equal((await site(asha, "POST", "/api/v1/follow-social/verify", { form: shot({ platform: "Instagram", socialId: "" }) })).status, 422);
    assert.equal((await site(asha, "POST", "/api/v1/follow-social/verify", { form: shot({ platform: "Instagram", socialId: "@asha" }, { data: Buffer.from("x"), type: "text/plain", name: "a.txt" }) })).status, 422);
    assert.equal((await site(asha, "POST", "/api/v1/follow-social/verify", { form: shot({ platform: "Snapchat", socialId: "@asha" }) })).status, 422);
    const ok = await site(asha, "POST", "/api/v1/follow-social/verify", { form: shot({ platform: "Instagram", socialId: "@asha" }) });
    assert.equal(ok.status, 200, JSON.stringify(ok.json));
    reqId = ok.json.data[0]._id;
    const doc = await db.collection("SocialFollow").findOne({ user: asha });
    assert.equal(doc.status, "pending");
    assert.equal(doc.points, 50);
    assert.match(doc.screenshot, /^[a-f0-9]{24}\.png$/);
    assert.ok(fs.existsSync(path.join(SHOTS, doc.screenshot)));
    assert.equal((await site(asha, "POST", "/api/v1/follow-social/verify", { form: shot({ platform: "Instagram", socialId: "@asha" }) })).status, 409);
    assert.equal((await site(ravi, "POST", "/api/v1/follow-social/verify", { form: shot({ platform: "Facebook", socialId: "ravi.fb" }) })).status, 200);
    const pages = await site(asha, "GET", "/api/v1/socials");
    assert.equal(pages.json.data.find((p) => p.platform === "Instagram").status, "pending");
});

test("members see only their own requests; the panel admin sees all", async () => {
    const mine = await site(asha, "GET", "/api/v1/follow-social/verify");
    assert.equal(mine.json.data.length, 1);
    const all = await site(boss, "GET", "/api/v1/follow-social/verify");
    assert.equal(all.json.data.length, 2);
});

test("MADP lists this brand's queue with masked e-mail, counts and paging; another brand's stays out", async () => {
    const r = await admin("GET", `${V1}/social-follows`);
    assert.equal(r.status, 200, JSON.stringify(r.json));
    assert.equal(r.json.data.total, 2);
    assert.deepEqual(r.json.data.counts, { pending: 2, approved: 0, rejected: 0 });
    assert.deepEqual(r.json.data.items.map((x) => x.handle), ["@asha", "ravi.fb"]);
    assert.deepEqual(r.json.data.items[0].member, { id: String(asha), name: "Asha D.", email: "a***@example.invalid" });
    assert.equal((await admin("GET", `${V1}/social-follows?member=${ravi}&status=all`)).json.data.total, 1);
    assert.equal((await admin("GET", `${V1}/social-follows?limit=1&page=2`)).json.data.items[0].handle, "ravi.fb");
    const one = await admin("GET", `${V1}/social-follows/${reqId}`);
    assert.deepEqual(one.json.data.screenshot, { contentType: "image/png", data: PNG.toString("base64") });
    const mho = await db.collection("SocialFollow").findOne({ user: mhoMember });
    assert.equal((await admin("GET", `${V1}/social-follows/${mho._id}`)).status, 404);
});

test("approve credits the points once into the member's ledger; approved is final; reject needs a reason", async () => {
    assert.equal((await admin("POST", `${V1}/social-follows/${reqId}/decision`, { decision: "approve" })).status, 400);
    const a = await admin("POST", `${V1}/social-follows/${reqId}/decision`, { decision: "approve", reason: "Screenshot shows the follow" });
    assert.equal(a.status, 200, JSON.stringify(a.json));
    assert.deepEqual(a.json.data, { id: String(reqId), member: String(asha), before: { status: "pending" }, after: { status: "approved" }, points: 50, credited: true });
    const rw = await db.collection("Reward").find({ user: asha, category: "social" }).toArray();
    assert.equal(rw.length, 1);
    assert.equal(rw[0].points, 50);
    assert.equal(rw[0].name, "Social follow: instagram");
    assert.equal((await admin("POST", `${V1}/social-follows/${reqId}/decision`, { decision: "reject", reason: "Changed my mind" })).status, 409);
    const doc = await db.collection("SocialFollow").findOne({ _id: new mongoose.Types.ObjectId(reqId) });
    assert.equal(doc.decidedBy, `madp:${ALICE}`);
    assert.equal(doc.reason, "Screenshot shows the follow");
    const ledger = await admin("GET", `${V1}/members/${asha}/ledger`);
    if (ledger.status === 200) assert.ok(JSON.stringify(ledger.json).includes("social"));
    const pages = await site(asha, "GET", "/api/v1/socials");
    assert.equal(pages.json.data.find((p) => p.platform === "Instagram").status, "approved");
    assert.equal((await site(asha, "POST", "/api/v1/follow-social/verify", { form: shot({ platform: "Instagram", socialId: "@asha2" }) })).status, 409);
});

test("the panel's own admin page can reject (PUT, as its page calls it); a member can't", async () => {
    const rv = await db.collection("SocialFollow").findOne({ user: ravi });
    assert.equal((await site(ravi, "PUT", `/api/v1/follow-social/verify/${rv._id}`, { json: { status: "approved" } })).status, 403);
    const r = await site(boss, "PUT", `/api/v1/follow-social/verify/${rv._id}`, { json: { status: "rejected" } });
    assert.equal(r.status, 200, JSON.stringify(r.json));
    assert.equal((await db.collection("SocialFollow").findOne({ _id: rv._id })).status, "rejected");
    assert.equal(await db.collection("Reward").countDocuments({ user: ravi }), 0);
    // a rejected member may send it again
    assert.equal((await site(ravi, "POST", "/api/v1/follow-social/verify", { form: shot({ platform: "Facebook", socialId: "ravi.fb" }) })).status, 200);
});
