// MADP Panel API Contract 1.19.0, admin.event_themes: the special-event themes of the member dashboards
// (app/member/eventThemes.js). Real routes and MongoDB: what MADP may send, who gets which days, and the member's choice.
//   MONGO_URL=mongodb://127.0.0.1:27017/mfr_events node --test --test-force-exit tests/madp.event-themes.test.mjs
import test from "node:test";
import crypto from "node:crypto";
import http from "node:http";
import assert from "node:assert/strict";

process.env.JWT_SECRET = process.env.JWT_SECRET || "test-secret";
const SECRET = "test-admin-secret-0123456789abcdef";
const ORIGIN = "www.myfrequentrewards.com", OTHER = "www.myhealthopinions.com";
const CATEGORY = "b2c";
process.env.MADP_ADMIN_API_SECRETS = SECRET;
process.env.MADP_ADMIN_API_ORIGINS = `${ORIGIN},${OTHER}`;

const { default: mongoose } = await import("mongoose");
const { default: express } = await import("express");
const { default: cookieParser } = await import("cookie-parser");
const { default: fileUpload } = await import("express-fileupload");
const { default: appRoute } = await import("../app/routes/index.js");
const { setOrigin } = await import("../app/utils/index.js");
const { generate } = await import("../app/utils/token.js");
const { sign } = await import("../app/admin/auth.js");

await mongoose.connect(process.env.MONGO_URL || "mongodb://127.0.0.1:27017/mfr_event_themes");
await mongoose.connection.db.dropDatabase();
const IndexModels = await import("../app/model/index.js");
await Promise.all(Object.values(IndexModels).map((m) => m.init?.().then(() => m.createIndexes()).catch(() => {})));
const app = express();
app.use([express.json({ type: (req) => !req.url.startsWith("/api/v1/admin/") && /json/i.test(req.headers["content-type"] || "") }), cookieParser(), fileUpload(), setOrigin, appRoute]);
const server = await new Promise((r) => { const s = app.listen(0, "127.0.0.1", () => r(s)); });
const PORT = server.address().port;
test.after(async () => { server.close(); await mongoose.connection.db.dropDatabase(); await mongoose.disconnect(); });

async function call(method, p, body, { as = ORIGIN } = {}) {
    const path = `/api/v1/admin${p}`, raw = body ? JSON.stringify(body) : "", actor = "11111111-2222-4333-8444-555555555555";
    const ts = String(Math.floor(Date.now() / 1000)), nonce = crypto.randomBytes(16).toString("hex");
    const res = await fetch(`http://127.0.0.1:${PORT}${path}`, { method, body: raw || undefined, headers: { "content-type": "application/json", "x-madp-timestamp": ts, "x-madp-origin": as, "x-madp-actor": actor, "x-madp-nonce": nonce, "x-madp-signature": sign(SECRET, { nonce, timestamp: ts, method, path, origin: as, actor, body: raw }) } });
    return { status: res.status, body: await res.json().catch(() => ({})) };
}
/** A call from the member site: the Host header is the brand (setOrigin), so it goes through node:http. */
function member(method, p, tok, json) {
    const body = json ? Buffer.from(JSON.stringify(json)) : null;
    return new Promise((resolve, reject) => {
        const headers = { host: ORIGIN, ...(tok ? { authorization: `Bearer ${tok}` } : {}), ...(body ? { "content-type": "application/json", "content-length": body.length } : {}) };
        const r = http.request({ host: "127.0.0.1", port: PORT, method, path: `/api/v1${p}`, headers }, (res) => {
            let s = ""; res.on("data", (c) => (s += c)); res.on("end", () => { let j = {}; try { j = JSON.parse(s); } catch { /* not json */ } resolve({ status: res.statusCode, body: j }); });
        });
        r.on("error", reject);
        if (body) r.write(body);
        r.end();
    });
}
const db = mongoose.connection.db;
const up = true;
const person = async (first, more = {}) => (await db.collection("User").insertOne({ origin: ORIGIN, isActive: true, isDeleted: false, createdAt: new Date(), updatedAt: new Date(), name: { first, last: "Demo" }, mail: `${first.toLowerCase()}@example.invalid`, category: CATEGORY, ...more })).insertedId;
const asha = await person("Asha", { address: [{ tag: "home", country: "in" }] }), ravi = await person("Ravi", { address: [{ tag: "home", country: "united states" }] });
const ashaToken = generate({ _id: String(asha), origin: ORIGIN }), raviToken = generate({ _id: String(ravi), origin: ORIGIN });
const zoeToken = generate({ _id: String(await person("Zoe")), origin: ORIGIN });

/* ------------------------------------------------------------------------------------------------ */
const iso = (n) => new Date(Date.now() + n * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
const event = (id, more = {}) => ({
    id, name: "Demo day", category: "festival", level: 1, tone: "celebration", start: iso(7), end: iso(7), from: iso(0), to: iso(7),
    countries: [], audiences: [], cultural: false, boost: 0, greeting: "Happy demo day, {name}", message: "Have a good one.",
    theme: { pal: ["#ff9933", "#138808", "#000080", "#ffffff"], hero: "flag:IN", with: ["kite"], land: "redfort", layers: ["fall:petal+kite:0.5"], trim: "bunting", open: "burst", tap: ["petal"] },
    ...more,
});
const calendar = (events, more = {}) => ({ on: true, version: "abc123", from: iso(-1), to: iso(150), events, ...more });
const mine = async (tok) => { const r = await member("GET", "/me/event-themes", tok); assert.equal(r.body.status, "success", JSON.stringify(r.body)); return r.body.data; };
const ids = async (tok) => (await mine(tok)).events.map((e) => e.id);

test("the panel offers the special-event themes", async () => {
    const { CONTRACT_VERSION, CAPABILITIES } = await import("../app/admin/contract.js");
    assert.ok(["1.19.0", "1.20.0", "1.21.0", "1.22.0", "1.23.0", "1.24.0", "1.25.0", "1.27.0"].includes(CONTRACT_VERSION));
    assert.ok(CAPABILITIES.includes("admin.event_themes"));
});

test("nothing is shown before MADP sent a calendar", async (t) => {
    if (!up) return t.skip("no MongoDB");
    assert.deepEqual(await mine(ashaToken), { on: false, country: "IN", events: [], prefs: { mode: "all", hidden: [] } });
    assert.equal((await call("GET", "/event-themes")).body.data.version, null);
});

test("keeps what MADP sends for its own brand, and gives a member only the coming days of the member's country", async (t) => {
    if (!up) return t.skip("no MongoDB");
    const r = await call("PUT", "/event-themes", calendar([
        event("everywhere"),
        event("india", { countries: ["IN"] }),
        event("usa", { countries: ["US"] }),
        event("not-india", { except: ["IN"] }),
        event("over", { from: iso(-9), start: iso(-3), end: iso(-3), to: iso(-3) }),
        event("far", { from: iso(60), start: iso(67), end: iso(67), to: iso(67) }),
    ]));
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.data.version, "abc123");
    assert.equal(r.body.data.events, 6);
    assert.deepEqual(await ids(ashaToken), ["everywhere", "india"]);
    // Ravi's country is written out in full; Zoe gave none and sees only what belongs to everyone
    assert.deepEqual(await ids(raviToken), ["everywhere", "usa", "not-india"]);
    assert.deepEqual(await ids(zoeToken), ["everywhere", "not-india"]);
    const [first] = (await mine(ashaToken)).events;
    assert.equal(first.greeting, "Happy demo day, {name}");
    assert.equal(first.theme.hero, "flag:IN");
    assert.equal((await call("GET", "/event-themes", null, { as: OTHER })).body.data.events, 0);
});

test("refuses a calendar with anything that is not a plain event, and keeps the old one", async (t) => {
    if (!up) return t.skip("no MongoDB");
    const theme = event("x").theme;
    for (const bad of [
        calendar([event("Bad Id")]),
        calendar([event("a1", { greeting: "<img src=x onerror=alert(1)>" })]),
        calendar([event("a1", { theme: { ...theme, pal: ['red"/><script>', "#138808", "#000080", "#ffffff"] } })]),
        calendar([event("a1", { theme: { ...theme, layers: ["<svg>"] } })]),
        calendar([event("a1", { start: "tomorrow" })]),
        calendar([event("a1", { theme: undefined })]),
        calendar([], { on: "yes" }),
        calendar("none"),
        calendar(Array.from({ length: 1501 }, () => event("a1"))),
    ]) {
        const r = await call("PUT", "/event-themes", bad);
        assert.equal(r.status, 400, JSON.stringify(r.body).slice(0, 200));
        assert.ok(JSON.stringify(r.body).includes("invalid_value"));
    }
    assert.deepEqual(await ids(ashaToken), ["everywhere", "india"]);
});

test("a member's choice is kept, counted for MADP, and checked", async (t) => {
    if (!up) return t.skip("no MongoDB");
    const put = (body, tok = ashaToken) => member("PUT", "/me/event-themes", tok, body);
    assert.deepEqual((await put({ mode: "essential", hidden: ["india", "india"] })).body.data, { mode: "essential", hidden: ["india"] });
    assert.deepEqual((await mine(ashaToken)).prefs, { mode: "essential", hidden: ["india"] });
    assert.deepEqual((await mine(raviToken)).prefs, { mode: "all", hidden: [] });
    for (const bad of [{ mode: "loud", hidden: [] }, { mode: "off", hidden: "india" }, { mode: "off", hidden: ["<b>"] }]) assert.notEqual((await put(bad)).body.status, "success");
    await put({ mode: "off", hidden: [] }, raviToken);
    assert.deepEqual((await call("GET", "/event-themes")).body.data.members, { all: 0, essential: 1, off: 1 });
    const anonymous = await member("GET", "/me/event-themes", null);
    assert.ok(anonymous.status === 401 || anonymous.body.status !== "success" || anonymous.body.data.on === false);
});

test("switched off in MADP: the dashboards go back to their own look", async (t) => {
    if (!up) return t.skip("no MongoDB");
    await call("PUT", "/event-themes", calendar([], { on: false, version: "off1" }));
    const m = await mine(ashaToken);
    assert.equal(m.on, false);
    assert.deepEqual(m.events, []);
});
