// Ad manager (app/ads) against a real MongoDB.
//   MONGO_URL=mongodb://127.0.0.1:27017/mfr_ads_test node --test --test-force-exit tests/ads.manager.test.mjs
import test from "node:test";
import crypto from "node:crypto";
import assert from "node:assert/strict";
import dns from "node:dns";
import http from "node:http";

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
const Switches = await import("../app/engagement/switches.js");

await mongoose.connect(process.env.MONGO_URL || "mongodb://127.0.0.1:27017/mfr_ads_test");
await mongoose.connection.db.dropDatabase();
const IndexModels = await import("../app/model/index.js");
await Promise.all(Object.values(IndexModels).map((m) => m.init?.().then(() => m.createIndexes()).catch(() => {})));
const app = express();
app.use([express.json({ type: (req) => !req.url.startsWith("/api/v1/admin/") && /json/i.test(req.headers["content-type"] || "") }), setOrigin, appRoute]);
const server = await new Promise((r) => { const s = app.listen(0, "127.0.0.1", () => r(s)); });
const PORT = server.address().port;
const ALICE = "11111111-2222-4333-8444-555555555555";
const BOB = "66666666-7777-4888-9999-aaaaaaaaaaaa";
async function admin(method, path, body, { origin = MFR, actor = ALICE } = {}) {
    const raw = body ? JSON.stringify(body) : "";
    const ts = String(Math.floor(Date.now() / 1000));
    const nonce = crypto.randomBytes(16).toString("hex");
    const res = await fetch(`http://127.0.0.1:${PORT}${path}`, {
        method, body: raw || undefined,
        headers: { "content-type": "application/json", "x-madp-timestamp": ts, "x-madp-origin": origin, "x-madp-actor": actor, "x-madp-nonce": nonce, "x-madp-signature": sign(SECRET, { nonce, timestamp: ts, method, path, origin, actor, body: raw }) },
    });
    return { status: res.status, json: await res.json().catch(() => ({})) };
}
// the brand is the Host header, which fetch() won't set
const site = (method, path, body, host = MFR, extra = {}) => new Promise((resolve, reject) => {
    const raw = body ? JSON.stringify(body) : "";
    const req = http.request({ host: "127.0.0.1", port: PORT, path, method, headers: { host, "content-type": "application/json", "content-length": Buffer.byteLength(raw), "x-real-ip": `10.9.${Math.floor(Math.random() * 200)}.1`, ...extra } }, (res) => {
        let t = ""; res.on("data", (c) => { t += c; });
        res.on("end", () => { let json = {}; try { json = JSON.parse(t); } catch { json = { text: t }; } resolve({ status: res.statusCode, json }); });
    });
    req.on("error", reject);
    if (raw) req.write(raw);
    req.end();
});
const base = {
    name: "Brightpath spring", advertiser: "Brightpath Academy", kind: "sponsor", title: "Learn a new skill", body: "Short courses.",
    cta: "Start", url: "https://example.com/brightpath", placements: [{ slot: "home.feature", priority: 7 }],
};

test("bad input is refused: http links, scripts in links, unknown slots, house-only and teen slots", async () => {
    for (const [patch, code] of [
        [{ url: "http://example.com" }, "invalid_value"],
        [{ url: "javascript:alert(1)" }, "invalid_value"],
        [{ image: "data:image/png;base64,AAAA" }, "invalid_value"],
        [{ placements: [{ slot: "nowhere" }] }, "invalid_slot"],
        [{ placements: [{ slot: "home.family" }] }, "invalid_slot"],
        [{ kind: "house", placements: [{ slot: "teens.note" }] }, "invalid_slot"],
        [{ c1: "red" }, "invalid_value"],
        [{ startAt: "2026-12-10", endAt: "2026-12-01" }, "invalid_value"],
    ]) {
        const r = await admin("POST", "/api/v1/admin/ads/campaigns", { ...base, ...patch });
        assert.equal(r.status, 400, JSON.stringify(patch));
        assert.equal(r.json.code, code, JSON.stringify(patch));
    }
    const r = await admin("POST", "/api/v1/admin/ads/campaigns", { ...base, title: "<b>Learn</b> <script>x</script>now" });
    assert.equal(r.status, 200);
    assert.equal(r.json.data.title, "Learn xnow", "tags are stripped");
});

test("life cycle: draft → pending → approved by a second admin → paused → resumed → ended; edits need approval again", async () => {
    const made = (await admin("POST", "/api/v1/admin/ads/campaigns", base)).json.data;
    assert.equal(made.status, "draft");
    const id = made.id;
    assert.equal((await admin("POST", `/api/v1/admin/ads/campaigns/${id}/approve`)).status, 409, "a draft can't be approved");
    assert.equal((await admin("POST", `/api/v1/admin/ads/campaigns/${id}/submit`)).json.data.status, "pending");
    const self = await admin("POST", `/api/v1/admin/ads/campaigns/${id}/approve`);
    assert.equal(self.status, 403);
    assert.equal(self.json.code, "four_eyes");
    assert.equal((await admin("POST", `/api/v1/admin/ads/campaigns/${id}/approve`, null, { actor: BOB })).json.data.status, "active");
    assert.equal((await admin("POST", `/api/v1/admin/ads/campaigns/${id}/pause`)).json.data.status, "paused");
    assert.equal((await admin("POST", `/api/v1/admin/ads/campaigns/${id}/resume`)).json.data.status, "active");
    const edited = await admin("PUT", `/api/v1/admin/ads/campaigns/${id}`, { title: "A different promise" });
    assert.equal(edited.json.data.status, "pending", "a live ad whose text changed goes back for approval");
    const same = await admin("PUT", `/api/v1/admin/ads/campaigns/${id}`, { name: "Renamed only" });
    assert.equal(same.json.data.status, "pending");
    assert.equal((await admin("POST", `/api/v1/admin/ads/campaigns/${id}/reject`, { reason: "no" })).json.code, "reason_required");
    assert.equal((await admin("POST", `/api/v1/admin/ads/campaigns/${id}/reject`, { reason: "Claim is not backed" }, { actor: BOB })).json.data.status, "rejected");
    assert.equal((await admin("POST", `/api/v1/admin/ads/campaigns/${id}/submit`)).json.data.status, "pending");
    assert.equal((await admin("POST", `/api/v1/admin/ads/campaigns/${id}/approve`, null, { actor: BOB })).json.data.status, "active");
    assert.equal((await admin("POST", `/api/v1/admin/ads/campaigns/${id}/delete`)).status, 409, "a live ad can't be deleted");
    assert.equal((await admin("POST", `/api/v1/admin/ads/campaigns/${id}/end`)).json.data.status, "expired");
    const history = (await admin("GET", `/api/v1/admin/ads/campaigns/${id}`)).json.data.history.map((h) => h.to);
    assert.deepEqual(history.slice(0, 3), ["draft", "pending", "active"]);
});

test("dates: a future start is scheduled, a past end is expired", async () => {
    const future = (await admin("POST", "/api/v1/admin/ads/campaigns", { ...base, name: "Later", startAt: new Date(Date.now() + 86400000).toISOString() })).json.data;
    await admin("POST", `/api/v1/admin/ads/campaigns/${future.id}/submit`);
    assert.equal((await admin("POST", `/api/v1/admin/ads/campaigns/${future.id}/approve`, null, { actor: BOB })).json.data.status, "scheduled");
    const list = (await admin("GET", "/api/v1/admin/ads/campaigns?status=scheduled")).json.data;
    assert.ok(list.campaigns.some((c) => c.id === future.id));
    assert.ok(list.counts.expired >= 1);
});

test("serving: off until the ads_site switch is on; best priority wins; switched-off spaces come back as null; brands stay apart", async () => {
    const hi = (await admin("POST", "/api/v1/admin/ads/campaigns", { ...base, name: "High", title: "High priority", placements: [{ slot: "home.feature", priority: 9 }, { slot: "home.note" }] })).json.data;
    await admin("POST", `/api/v1/admin/ads/campaigns/${hi.id}/submit`);
    await admin("POST", `/api/v1/admin/ads/campaigns/${hi.id}/approve`, null, { actor: BOB });
    let r = await site("GET", "/api/v1/ads/serve");
    assert.equal(r.json.data.enabled, false, "switch is off by default");
    await admin("PUT", "/api/v1/admin/switches/ads_site", { on: true, reason: "Testing ads on the website" });
    Switches.forget();
    r = await site("GET", "/api/v1/ads/serve");
    assert.equal(r.json.data.enabled, true);
    assert.equal(r.json.data.placements["home.feature"].creatives[0].title, "High priority");
    assert.equal(r.json.data.placements["home.feature"].creatives[0].campaignId, hi.id);
    assert.equal(r.json.data.placements["member.dashboard"], undefined, "member spaces are not served to the website");
    await admin("PUT", "/api/v1/admin/ads/slots/home.note", { on: false, reason: "too busy" });
    r = await site("GET", "/api/v1/ads/serve");
    assert.equal(r.json.data.placements["home.note"], null);
    const other = await site("GET", "/api/v1/ads/serve", null, T2O);
    assert.deepEqual(other.json.data.placements, {}, "another brand sees none of MFR's ads");
    const slots = (await admin("GET", "/api/v1/admin/ads/slots")).json.data;
    assert.equal(slots.slots.find((s) => s.id === "home.note").on, false);
    assert.ok(slots.noAdZones.length >= 5);
});

test("teen pages and teen members only get teen-safe Frequent Research products", async () => {
    const seeded = (await admin("POST", "/api/v1/admin/ads/campaigns/demo")).json.data;
    assert.equal(seeded.created, 5);
    assert.ok(seeded.campaigns.every((c) => c.demo && c.status === "draft"), "demo ads are drafts and never approve themselves");
    assert.equal((await admin("POST", "/api/v1/admin/ads/campaigns/demo")).json.data.created, 0, "loading twice adds nothing");
    for (const c of seeded.campaigns) {
        await admin("POST", `/api/v1/admin/ads/campaigns/${c.id}/submit`);
        await admin("POST", `/api/v1/admin/ads/campaigns/${c.id}/approve`, null, { actor: BOB });
    }
    const plain = (await site("GET", "/api/v1/ads/serve")).json.data;
    assert.ok(!Object.values(plain.placements).some((p) => p && p.creatives.some((c) => c.demo)), "approved DEMO ads are still not served");
    process.env.ADS_SERVE_DEMO = "on"; // showcase servers only
    const r = await site("GET", "/api/v1/ads/serve");
    delete process.env.ADS_SERVE_DEMO;
    const teen = r.json.data.placements["teens.note"].creatives;
    assert.ok(teen.length && teen.every((c) => c.kind === "house" && c.teenSafe));
    assert.equal(r.json.data.anchor.brand, "Turn2Opinion");
    const member = await site("GET", "/api/v1/ads/serve?area=member");
    assert.equal(member.json.data.enabled, false, "visitors who are not signed in get nothing for the member area");
});

test("counting: impressions, clicks, unique views (hashed), reports and a CSV that can't run formulas", async () => {
    const { campaigns } = (await admin("GET", "/api/v1/admin/ads/campaigns?q=High")).json.data;
    const id = campaigns[0].id;
    const ev = (type, extra = {}) => ({ type, slot: "home.feature", page: "/", device: "mobile", campaign: id, ...extra });
    let r = await site("POST", "/api/v1/ads/event", { vid: "abc12345xyz", events: [ev("impression"), ev("impression"), ev("click"), ev("expand"), ev("impression", { device: "desktop" })] });
    assert.equal(r.json.data.counted, 5);
    r = await site("POST", "/api/v1/ads/event", { events: [ev("impression"), { type: "impression", slot: "nowhere", campaign: id }, { type: "hack", slot: "home.feature", campaign: id }, ev("click", { campaign: { $gt: "" } })] });
    assert.equal(r.json.data.counted, 1, "unknown slots, types and odd ids are ignored");
    await site("POST", "/api/v1/ads/event", { events: [{ type: "impression", slot: "post.rail", page: "/blog/x", device: "desktop", creative: "t2o" }] });
    const a = (await admin("GET", "/api/v1/admin/ads/analytics")).json.data;
    const row = a.campaigns.find((c) => c.id === id);
    assert.equal(row.impressions, 4);
    assert.equal(row.clicks, 1);
    assert.equal(row.ctr, 25);
    assert.equal(row.unique, 1, "the same browser counts once a day");
    assert.ok(a.devices.find((d) => d.device === "mobile").impressions >= 3);
    assert.ok(a.campaigns.some((c) => c.id === "cfg:t2o" && c.demo));
    assert.ok(a.advertisers.find((x) => x.advertiser === "Brightpath Academy"));
    const stored = await IndexModels.AdUnique.findOne({}).lean();
    assert.ok(!JSON.stringify(stored).includes("abc12345xyz"), "the browser id itself is never stored");
    await admin("PUT", `/api/v1/admin/ads/campaigns/${id}`, { name: "=HYPERLINK(\"x\")" });
    const csv = (await admin("GET", "/api/v1/admin/ads/export")).json.data.csv;
    assert.match(csv.split("\n")[0], /^day,campaign,advertiser/);
    assert.ok(csv.includes("'=HYPERLINK"), "formula-looking cells are escaped");
});

test("the member portal's admin routes need an admin sign-in", async () => {
    assert.equal((await site("GET", "/api/v1/ads/admin/campaigns", null, MFR, { authorization: "Bearer not-a-token" })).status, 401);
    assert.equal((await site("GET", "/api/v1/ads/media/passwd%2e%2e")).status, 404);
});

test.after(async () => { server.close(); await mongoose.disconnect(); });
