// Members' ratings of MFR from the About section of the site, and MADP's Ratings screen (Panel API Contract 1.12.0,
// admin.ratings). Before this, MFR had no /api/v1/testimonial route: the site's "Rate us" sent the rating and nothing
// was saved.
//
//   MONGO_URL=mongodb://127.0.0.1:27017/mfr_ratings node --test --test-force-exit tests/madp.ratings.test.mjs
import test from "node:test";
import crypto from "node:crypto";
import http from "node:http";
import assert from "node:assert/strict";

process.env.JWT_SECRET = process.env.JWT_SECRET || "test-secret";
const SECRET = "test-admin-secret-0123456789abcdef";
const MFR = "www.myfrequentrewards.com", MHO = "www.myhealthopinions.com";
process.env.MADP_ADMIN_API_SECRETS = SECRET;
process.env.MADP_ADMIN_API_ORIGINS = `${MFR},${MHO}`;

const { default: mongoose } = await import("mongoose");
const { default: express } = await import("express");
const { default: cookieParser } = await import("cookie-parser");
const { default: fileUpload } = await import("express-fileupload");
const { default: appRoute } = await import("../app/routes/index.js");
const { setOrigin } = await import("../app/utils/index.js");
const { generate } = await import("../app/utils/token.js");
const { sign } = await import("../app/admin/auth.js");
const { CONTRACT_VERSION, CAPABILITIES } = await import("../app/admin/contract.js");

await mongoose.connect(process.env.MONGO_URL || "mongodb://127.0.0.1:27017/mfr_ratings");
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
test.after(async () => { server.close(); await mongoose.connection.db.dropDatabase(); await mongoose.disconnect(); });

async function admin(method, p, body, origin = MFR) {
    const raw = body ? JSON.stringify(body) : "";
    const ts = String(Math.floor(Date.now() / 1000));
    const nonce = crypto.randomBytes(16).toString("hex");
    const res = await fetch(`${BASE}${p}`, { method, body: raw || undefined, headers: { "content-type": "application/json", "x-madp-timestamp": ts, "x-madp-origin": origin, "x-madp-actor": ALICE, "x-madp-nonce": nonce, "x-madp-signature": sign(SECRET, { nonce, timestamp: ts, method, path: p, origin, actor: ALICE, body: raw }) } });
    return { status: res.status, json: await res.json().catch(() => ({})) };
}
/** A call from the member site: the Host header is the brand (setOrigin), so it goes through node:http. */
async function site(id, method, json) {
    const body = json ? Buffer.from(JSON.stringify(json)) : null;
    return new Promise((resolve, reject) => {
        const headers = { host: MFR, ...(id ? { authorization: `Bearer ${generate({ _id: String(id), origin: MFR })}` } : {}), ...(body ? { "content-type": "application/json", "content-length": body.length } : {}) };
        const r = http.request({ host: "127.0.0.1", port: PORT, method, path: "/api/v1/testimonial", headers }, (res) => {
            let s = ""; res.on("data", (c) => (s += c)); res.on("end", () => { let j = {}; try { j = JSON.parse(s); } catch { /* not json */ } resolve({ status: res.statusCode, json: j }); });
        });
        r.on("error", reject);
        if (body) r.write(body);
        r.end();
    });
}
const db = mongoose.connection.db;
const base = (origin, d = 0) => ({ origin, isActive: true, isDeleted: false, createdAt: new Date(Date.now() - d * 60000), updatedAt: new Date() });
const mk = async (origin, first, extra = {}) => (await db.collection("User").insertOne({ ...base(origin), name: { first, last: "Demo" }, mail: `${first.toLowerCase()}@example.invalid`, category: "b2c", ...extra })).insertedId;
const asha = await mk(MFR, "Asha", { address: [{ tag: "home", country: "in" }] });
const ravi = await mk(MFR, "Ravi", { phone: "+910000000000" });
const teen = await mk(MFR, "Tia", { category: "b2c-minor", isMinor: true });
const mhoMember = await mk(MHO, "Arjun");
// saved before statuses existed (an admin added it; already on the site)
const old = (await db.collection("Testimonial").insertOne({ ...base(MFR, 60), reviewer: ravi, rate: 4, message: "Older review already on the site" })).insertedId;
const other = (await db.collection("Testimonial").insertOne({ ...base(MHO, 1), reviewer: mhoMember, rate: 1, message: "Other brand", status: "pending" })).insertedId;

test("discovery declares 1.12.0 with admin.ratings", () => {
    assert.ok(["1.12.0", "1.14.0", "1.15.0", "1.16.0", "1.18.0", "1.19.0", "1.20.0", "1.21.0", "1.22.0", "1.23.0", "1.24.0", "1.25.0", "1.26.0"].includes(CONTRACT_VERSION));
    assert.ok(CAPABILITIES.includes("admin.ratings"));
});

let mine;
test("a member saves a rating (PUT rate/message or POST rating/text); it waits and is not public yet", async () => {
    assert.equal((await site(null, "PUT", { rate: 5, message: "Great" })).status, 401);
    assert.equal((await site(teen, "PUT", { rate: 5, message: "Great panel" })).status, 403);
    assert.equal((await site(asha, "PUT", { rate: 9, message: "Great panel" })).status, 400);
    assert.equal((await site(asha, "PUT", { rate: 5, message: "" })).status, 400);
    const r = await site(asha, "PUT", { rate: 5, message: "Quick payouts and <b>friendly</b> support", name: "Fake Name" });
    assert.equal(r.status, 200, JSON.stringify(r.json));
    assert.equal(r.json.data.status, "pending");
    mine = r.json.data.id;
    const again = await site(asha, "POST", { rating: 4, text: "Quick payouts and friendly support team" });
    assert.equal(again.status, 200);
    assert.equal(again.json.data.id, mine);
    const saved = await db.collection("Testimonial").find({ origin: MFR, reviewer: asha }).toArray();
    assert.equal(saved.length, 1);
    assert.equal(saved[0].rate, 4);
    const pub = await site(null, "GET");
    assert.equal(pub.status, 200);
    assert.deepEqual(pub.json.data.map((x) => x.id), [String(old)]);
    assert.equal(pub.json.data[0].name, "Ravi D.");
    assert.ok(!JSON.stringify(pub.json).includes("example.invalid"));
    assert.ok(!JSON.stringify(pub.json).includes("+91"));
});

test("MADP lists MFR's ratings newest first, e-mail masked, with counts and the average", async () => {
    const r = await admin("GET", `${V1}/ratings`);
    assert.equal(r.status, 200, JSON.stringify(r.json));
    const d = r.json.data;
    assert.equal(d.total, 1);
    assert.equal(d.items[0].member.name, "Asha D.");
    assert.ok(!d.items[0].member.email.startsWith("asha@"));
    assert.equal(d.items[0].rating, 4);
    assert.deepEqual(d.counts, { pending: 1, approved: 1, rejected: 0 });
    assert.equal(d.average, 4);
    const all = (await admin("GET", `${V1}/ratings?status=all`)).json.data;
    assert.deepEqual(all.items.map((x) => x.member.name), ["Asha D.", "Ravi D."]);
    assert.equal((await admin("GET", `${V1}/ratings?status=all&rating=4`)).json.data.total, 2);
    assert.equal((await admin("GET", `${V1}/ratings?status=all&member=${ravi}`)).json.data.total, 1);
    assert.equal((await admin("GET", `${V1}/ratings?status=nope`)).status, 400);
    const o = (await admin("GET", `${V1}/ratings`, null, MHO)).json.data;
    assert.deepEqual(o.items.map((x) => x.id), [String(other)]);
});

test("approve shows it on the site, reject takes it down, the same decision twice is 409", async () => {
    assert.equal((await admin("GET", `${V1}/ratings/${mine}`)).json.data.status, "pending");
    assert.equal((await admin("POST", `${V1}/ratings/${mine}/decision`, { decision: "approve" })).status, 400);
    assert.equal((await admin("POST", `${V1}/ratings/${mine}/decision`, { decision: "approve", reason: "Fair review" }, MHO)).status, 404);
    const a = await admin("POST", `${V1}/ratings/${mine}/decision`, { decision: "approve", reason: "Fair and polite review" });
    assert.equal(a.status, 200, JSON.stringify(a.json));
    assert.deepEqual(a.json.data.after, { status: "approved" });
    assert.equal((await admin("POST", `${V1}/ratings/${mine}/decision`, { decision: "approve", reason: "Approve it again" })).status, 409);
    let pub = (await site(null, "GET")).json.data;
    assert.deepEqual(pub.map((x) => x.id), [mine, String(old)]);
    assert.equal(pub[0].country, "in");
    const down = await admin("POST", `${V1}/ratings/${mine}/decision`, { decision: "reject", reason: "Member asked to remove it" });
    assert.deepEqual(down.json.data.after, { status: "rejected" });
    const legacy = await admin("POST", `${V1}/ratings/${old}/decision`, { decision: "reject", reason: "Not about the panel" });
    assert.deepEqual(legacy.json.data.before, { status: "approved" });
    pub = (await site(null, "GET")).json.data;
    assert.deepEqual(pub, []);
    const row = await db.collection("Testimonial").findOne({ _id: new mongoose.Types.ObjectId(mine) });
    assert.match(row.decidedBy, /^madp:/);
});
