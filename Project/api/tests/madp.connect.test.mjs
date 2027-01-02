// MADP Panel API Contract 1.21.0, admin.connect: Connect in the member dashboard (app/member/connect.js). Real routes
// and MongoDB: what shows when, what is sent to Connect, the notice, and a parent's yes or no.
//   MONGO_URL=mongodb://127.0.0.1:27017/mfr_connect node --test --test-force-exit tests/madp.connect.test.mjs
import test from "node:test";
import crypto from "node:crypto";
import http from "node:http";
import { EventEmitter } from "node:events";
import assert from "node:assert/strict";
import { SAM_TERMS_VERSION } from "../app/member/samTerms.js";

process.env.JWT_SECRET = process.env.JWT_SECRET || "test-secret";
process.env.EMAIL_SERVICE_URL = "http://email:3000"; // played by this test
const SECRET = "test-admin-secret-0123456789abcdef";
const ORIGIN = "www.myfrequentrewards.com", OTHER = "www.myhealthopinions.com";
const CATEGORY = "b2c";
const TEEN = "b2c-minor";
const CONTRACT_FILE = "../app/admin/contract.js";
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

await mongoose.connect(process.env.MONGO_URL || "mongodb://127.0.0.1:27017/mfr_connect");
await mongoose.connection.db.dropDatabase();
const IndexModels = await import("../app/model/index.js");
await Promise.all(Object.values(IndexModels).map((m) => m.init?.().then(() => m.createIndexes()).catch(() => {})));
const app = express();
app.use([express.json({ type: (req) => !req.url.startsWith("/api/v1/admin/") && /json/i.test(req.headers["content-type"] || "") }), express.urlencoded({ extended: false }), cookieParser(), fileUpload(), setOrigin, appRoute]);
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
async function member(method, p, tok, data) {
    const form = data instanceof URLSearchParams;
    const body = data ? Buffer.from(form ? String(data) : JSON.stringify(data)) : null;
    return new Promise((resolve, reject) => {
        const headers = { host: ORIGIN, ...(tok ? { authorization: `Bearer ${tok}` } : {}), ...(body ? { "content-type": form ? "application/x-www-form-urlencoded" : "application/json", "content-length": body.length } : {}) };
        const r = http.request({ host: "127.0.0.1", port: PORT, method, path: `/api/v1${p}`, headers }, (res) => {
            let s = ""; res.on("data", (c) => (s += c)); res.on("end", () => { let j = {}; try { j = JSON.parse(s); } catch { /* not json */ } resolve({ status: res.statusCode, body: j, text: s, type: res.headers["content-type"], location: res.headers.location }); });
        });
        r.on("error", reject);
        if (body) r.write(body);
        r.end();
    });
}
const db = mongoose.connection.db;
const up = true;
const person = async (first, more = {}) => (await db.collection("User").insertOne({ origin: ORIGIN, isActive: true, isDeleted: false, createdAt: new Date(), updatedAt: new Date(), name: { first, last: "Demo" }, mail: `${first.toLowerCase()}@example.invalid`, category: CATEGORY, ...more })).insertedId;
const tara = await person("Tara", { category: TEEN });
const teenToken = generate({ _id: String(tara), origin: ORIGIN });
const asha = await person("Asha"), ravi = await person("Ravi");
const ashaToken = generate({ _id: String(asha), origin: ORIGIN }), raviToken = generate({ _id: String(ravi), origin: ORIGIN });
const after = test.after;
/** What the parent's browser does with the link: opens the page, or presses one of its buttons. */
const parent = (method, t, answer, more = { v: SAM_TERMS_VERSION, agree: "1" }) => (method === "GET" ? member("GET", `/connect-parent?t=${t}`) : member("POST", "/connect-parent", undefined, new URLSearchParams({ t, answer, ...more })));
const PARENT = "pia.demo@example.invalid";
const parentReady = async () => {
    const g = await db.collection("TeenGuardian").insertOne({ origin: ORIGIN, email: PARENT, name: { first: "Pia", last: "Demo" }, onboarding: { submittedAt: new Date(), answers: {} } });
    const reg = await db.collection("TeenRegistration").insertOne({ origin: ORIGIN, teen: tara, guardian: g.insertedId, status: "active", decision: { value: "yes", at: new Date() }, history: [], createdAt: new Date() });
    await db.collection("TeenConsent").insertOne({ registration: reg.insertedId, party: "guardian", version: "test", acceptedAt: new Date(), statements: [] });
};
const parentGone = () => db.collection("TeenRegistration").updateOne({ teen: tara }, { $set: { status: "withdrawn" } });

/* The panel's mail service, and Connect itself, played here: the real calls over HTTP, with no message sent. */
const mails = [], launches = [];
let mailWorks = true, answer = () => [201, { url: "https://connect.example.test/launch#code=demo", code: "demo", expiresAt: "2026-12-28T20:00:00.000Z" }];
let newsAnswer = () => [200, { items: [] }];
let pushAnswer = () => [200, { available: true, key: "demo-public-key", on: false }];
const realRequest = http.request;
http.request = function (options, done) {
    if (options?.hostname !== "email") return realRequest.apply(this, arguments);
    const req = new EventEmitter();
    req.setTimeout = () => req;
    let sent = "";
    req.write = (c) => { sent += c; return true; };
    req.end = (c) => {
        if (c) sent += c;
        if (mailWorks) mails.push(JSON.parse(sent));
        const res = new EventEmitter();
        res.statusCode = mailWorks ? 200 : 500;
        setImmediate(() => { done(res); res.emit("data", JSON.stringify({ status: mailWorks ? "success" : "error" })); res.emit("end"); });
    };
    return req;
};
const connectServer = await new Promise((r) => {
    const s = http.createServer((req, res) => {
        let b = ""; req.on("data", (c) => (b += c)); req.on("end", () => {
            launches.push({ path: req.url, auth: req.headers.authorization, body: JSON.parse(b) });
            const [status, data] = req.url.endsWith("/news") ? newsAnswer() : req.url.endsWith("/push") ? pushAnswer() : answer(); res.writeHead(status, { "content-type": "application/json" }); res.end(JSON.stringify(data));
        });
    }).listen(0, "127.0.0.1", () => r(s));
});
after(() => { http.request = realRequest; connectServer.close(); });

const KEY = "demo-connect-key-for-tests-only-0123456789";
const save = (more = {}) => ({ live: true, url: `http://127.0.0.1:${connectServer.address().port}`, listing: "notice", noticeDays: 14, notice: { title: "New: Connect", message: "Say hello to Connect." }, categories: [CATEGORY, TEEN], access: { types: [CATEGORY, TEEN], countriesOff: [], noCountry: true, rules: [], members: { on: [], off: [] } }, guardianMails: true, reason: "Demo reason for the test", ...more });
const state = async (tok) => (await member("GET", "/me/connect", tok)).body.data;
const act = (tok, action, more = {}) => member("POST", "/me/connect", tok, { action, ...more });
const getFile = (p) => member("GET", p);
const answers = () => db.collection("ConnectAnswer");
const tokenIn = (m) => m.content.match(/connect-parent\?t=([\w-]{43})/)[1];

test("Connect stays hidden until MADP switches it on, and only for the chosen member types", async (t) => {
    if (!up) return t.skip("no MongoDB");
    const { CONTRACT_VERSION, CAPABILITIES } = await import(CONTRACT_FILE);
    assert.equal(CONTRACT_VERSION, "1.27.0");
    assert.ok(CAPABILITIES.includes("admin.connect"));
    const first = await call("GET", "/connect/settings");
    assert.equal(first.status, 200);
    assert.equal(first.body.data.live, false);
    assert.equal(first.body.data.keySet, false);
    assert.deepEqual(await state(ashaToken), { show: false });
    assert.equal((await act(ashaToken, "open")).status, 404);

    const noKey = await call("PUT", "/connect/settings", save());
    assert.equal(noKey.status, 400);
    assert.equal(noKey.body.code, "no_key");
    for (const wrong of [{ url: "http://connect.example.test" }, { url: "https://user:pw@connect.example.test" }, { listing: "all" }, { noticeDays: 400 }, { categories: "all" }, { reason: "" }, { notice: { title: "", message: "" } }])
        assert.equal((await call("PUT", "/connect/settings", save({ key: KEY, ...wrong }))).status, 400, JSON.stringify(wrong));

    const saved = await call("PUT", "/connect/settings", save({ key: KEY, categories: [TEEN] }));
    assert.equal(saved.status, 200);
    assert.equal(saved.body.data.keySet, true);
    assert.ok(!JSON.stringify(saved.body).includes(KEY), "the key is never answered");
    const stored = await db.collection("ConnectSetting").findOne({ origin: ORIGIN });
    assert.ok(!JSON.stringify(stored).includes(KEY), "and is stored encrypted");
    assert.deepEqual(await state(ashaToken), { show: false }, "her member type is not chosen");

    assert.equal((await call("PUT", "/connect/settings", save())).status, 200, "a left-out key stays");
    assert.equal((await state(ashaToken)).show, true);
    assert.equal((await call("GET", "/connect/settings", undefined, { as: OTHER })).body.data.live, false, "another brand has its own settings");
});

test("opening Connect: a one-use address for this member only, without name or e-mail", async (t) => {
    if (!up) return t.skip("no MongoDB");
    const r = await act(ashaToken, "open", { section: "messages", externalUserId: String(ravi) });
    assert.equal(r.status, 200);
    assert.deepEqual(r.body.data, { url: "https://connect.example.test/launch#code=demo" });
    assert.deepEqual(launches.at(-1), { path: "/api/v1/panel-network/launch", auth: `Bearer ${KEY}`, body: { externalUserId: String(asha), section: "messages" } });
    await act(ashaToken, "open", { section: "admin" });
    assert.deepEqual(launches.at(-1).body, { externalUserId: String(asha) });

    const normal = answer;
    for (const [status, reason, code] of [[404, "not_ready", "preparing"], [404, "held", "held"], [404, "left_out", "closed"], [403, "suspended", "suspended"], [403, "off", "closed"], [403, "guardian", "preparing"], [500, "", "unreachable"]]) {
        answer = () => [status, { error: { code: "x", message: "internal words", details: { reason } } }];
        const e = await act(ashaToken, "open");
        assert.equal(e.body.code, code);
        assert.ok(!e.body.message.includes("internal"));
    }
    answer = () => [200, { url: "javascript:alert(1)" }];
    assert.equal((await act(ashaToken, "open")).status, 424);
    answer = normal;
    assert.equal((await member("POST", "/me/connect", undefined, { action: "open" })).status, 401);
});

test("the notice: shown until answered, its first date kept, and No thanks reaches MADP without a name", async (t) => {
    if (!up) return t.skip("no MongoDB");
    const before = new Date(Date.now() - 1000).toISOString();
    assert.equal((await state(ashaToken)).notice.title, "New: Connect");
    await act(ashaToken, "seen");
    const first = (await answers().findOne({ user: asha })).noticeAt;
    assert.ok(first);
    assert.ok((await state(ashaToken)).notice, "seen is not answered");
    await act(ashaToken, "ok");
    assert.equal((await state(ashaToken)).notice, null);
    assert.equal(+(await answers().findOne({ user: asha })).noticeAt, +first);

    const no = await act(raviToken, "no");
    assert.equal(no.body.data.optedOut, true);
    assert.equal(no.body.data.notice, null);
    const list = (await call("GET", `/connect/members?since=${encodeURIComponent(before)}&limit=500`)).body.data;
    assert.equal(list.total, 2);
    assert.deepEqual(Object.keys(list.items[0]).sort(), ["askedAt", "changedAt", "guardianConsentAt", "guardianDeclinedAt", "id", "noticeAt", "optedOutAt", "parentJoinAt"]);
    const rv = list.items.find((x) => x.id === String(ravi));
    assert.ok(rv.noticeAt && rv.optedOutAt);
    assert.equal(list.items.find((x) => x.id === String(asha)).optedOutAt, null);
    assert.equal((await call("GET", "/connect/members?limit=1&page=2")).body.data.items.length, 1);
    assert.equal((await call("GET", `/connect/members?since=${encodeURIComponent(new Date(Date.now() + 60000).toISOString())}`)).body.data.total, 0);
    assert.equal((await call("GET", "/connect/members?since=soon")).status, 400);
    assert.equal((await call("GET", "/connect/members", undefined, { as: OTHER })).body.data.total, 0);
    const c = (await call("GET", "/connect/settings")).body.data.counts;
    assert.deepEqual(c, { noticed: 2, optedOut: 1, guardianYes: 0, guardianNo: 0 });
});

test("a panel where members join by themselves invites them, and records no notice", async (t) => {
    if (!up) return t.skip("no MongoDB");
    await call("PUT", "/connect/settings", save({ listing: "join" }));
    await answers().deleteOne({ user: asha });
    const n = (await state(ashaToken)).notice;
    assert.equal(n.join, true);
    assert.equal(n.days, 0);
    await act(ashaToken, "seen");
    assert.equal(await answers().countDocuments({ user: asha }), 0);
    const total = (await call("GET", "/connect/members")).body.data.total;
    await act(ashaToken, "ok");
    assert.equal((await state(ashaToken)).notice, null);
    assert.equal((await answers().findOne({ user: asha })).noticeAt, undefined);
    assert.equal((await call("GET", "/connect/members")).body.data.total, total, "nothing for MADP to read");
    // who opened it needs no invitation any more
    await answers().deleteOne({ user: asha });
    assert.equal((await act(ashaToken, "open")).status, 200);
    assert.equal((await state(ashaToken)).notice, null);
    await call("PUT", "/connect/settings", save());
});

test("what pops up in the dashboard: who and where, never what was written, and nothing from another address", async (t) => {
    if (!up) return t.skip("no MongoDB");
    const own = save().url, at = "2026-12-29T03:00:00.000Z";
    const alert = { at, name: "Mira Demo", photo: `${own}/api/v1/avatars/a/b`, open: "/app?c=abc&m=def", sound: `${own}/sounds/pop.mp3`, volume: 40, seconds: 6, text: "sent you a message", preview: "secret" };
    const { preview, ...good } = alert;
    const ask = async (a) => { newsAnswer = () => [200, { items: [{ kind: "messages", count: 1, at, alert: a }] }]; await act(ashaToken, "open"); return (await member("GET", "/me/connect/news?fresh=1", ashaToken)).body.data.items[0].alert; };
    assert.deepEqual(await ask(alert), good);
    const bad = await ask({ ...alert, photo: "https://elsewhere.example/x.png", sound: "javascript:alert(1)", open: "https://elsewhere.example/", volume: 900, seconds: null });
    assert.deepEqual([bad.photo, bad.sound, bad.open, bad.volume, bad.seconds], [null, null, null, 100, null]);
    assert.equal(await ask(null), null);
    // several new things of one kind each say what they are; five at most, and each is checked the same
    newsAnswer = () => [200, { items: [{ kind: "updates", count: 9, at, alert, alerts: [...Array(6).fill(alert), null] }] }];
    await act(ashaToken, "open");
    const many = (await member("GET", "/me/connect/news?fresh=1", ashaToken)).body.data.items[0];
    assert.deepEqual(many.alerts, Array(5).fill(good));
    assert.ok(!JSON.stringify(many).includes("secret"));
    // a click on it opens exactly that chat
    await act(ashaToken, "open", { open: "/app?c=abc&m=def" });
    assert.equal(launches.at(-1).body.open, "/app?c=abc&m=def");
    await act(ashaToken, "open", { open: "https://elsewhere.example/" });
    assert.equal(launches.at(-1).body.open, undefined);
    newsAnswer = () => [200, { items: [] }];
});

test("the bell: what waits in SampConnect as numbers, asked once in a while, and quiet when it does not answer", async (t) => {
    if (!up) return t.skip("no MongoDB");
    const news = async (tok) => (await member("GET", "/me/connect/news", tok));
    const asked = () => launches.filter((l) => l.path.endsWith("/news")).length;
    const at = "2026-12-29T03:00:00.000Z";
    newsAnswer = () => [200, { items: [{ kind: "messages", count: 2, at, text: "secret" }, { kind: "gossip", count: 1, at }, { kind: "requests", count: 0, at }] }];
    const before = asked();
    const [a, b] = [await news(ashaToken), await news(ashaToken)];
    assert.equal(a.status, 200);
    assert.deepEqual(a.body.data, { items: [{ kind: "messages", count: 2, at, alert: null }] });
    assert.deepEqual(b.body.data, a.body.data);
    assert.equal(asked(), before + 1);
    const sent = launches.findLast((l) => l.path.endsWith("/news"));
    assert.deepEqual(sent.body, { externalUserId: String(asha) });
    assert.equal(sent.auth, `Bearer ${KEY}`);
    assert.deepEqual((await news(teenToken)).body.data, { items: [] }, "nothing for a teen without the parent's yes");
    assert.equal(asked(), before + 1);
    // read there: the next question is a fresh one
    newsAnswer = () => [200, { items: [] }];
    await act(ashaToken, "open");
    assert.deepEqual((await news(ashaToken)).body.data, { items: [] });
    // out of order: an empty bell, not an error, and SampConnect is left alone for a minute
    newsAnswer = () => [500, {}];
    const n = asked();
    assert.deepEqual((await news(raviToken)).body.data, { items: [] });
    await act(raviToken, "open");
    assert.equal((await news(raviToken)).status, 200);
    assert.equal(asked(), n + 1);
});

test("the SampConnect Terms at sign-up: shown until agreed to, never without the tick, and passed on when it opens", async (t) => {
    if (!up) return t.skip("no MongoDB");
    const terms = async (tok) => (await member("GET", "/me/connect/terms", tok)).body.data;
    const shown = await terms(raviToken);
    assert.equal(shown.needed, true);
    assert.match(shown.label, /^I have read and agree to the SampConnect Terms/);
    assert.ok(shown.sections.length >= 7 && shown.sections.every((x) => x.title && x.points.length));
    assert.deepEqual(await terms(teenToken), { needed: false }, "a parent decides for a teen");
    assert.equal((await act(teenToken, "terms", { version: shown.version, accepted: true })).status, 403);
    assert.equal((await act(raviToken, "terms", { version: shown.version })).body.code, "terms");
    assert.equal((await act(raviToken, "terms", { version: shown.version, accepted: "true" })).status, 400);
    assert.equal((await act(raviToken, "terms", { version: "2020-01-01", accepted: true })).body.code, "terms_changed");
    assert.equal((await terms(raviToken)).needed, true);
    await act(raviToken, "open");
    assert.equal(launches.at(-1).body.terms, undefined);
    assert.equal((await act(raviToken, "terms", { version: shown.version, accepted: true })).status, 200);
    assert.deepEqual(await terms(raviToken), { needed: false });
    await act(raviToken, "open");
    assert.equal(launches.at(-1).body.terms.version, shown.version);
    assert.ok(Math.abs(Date.parse(launches.at(-1).body.terms.acceptedAt) - Date.now()) < 60_000);
});

test("who deleted their SampConnect account starts again only by asking for it", async (t) => {
    if (!up) return t.skip("no MongoDB");
    const normal = answer;
    answer = () => [403, { error: { code: "FORBIDDEN", details: { reason: "deleted" } } }];
    assert.equal((await act(ashaToken, "open")).body.code, "deleted");
    assert.equal(launches.at(-1).body.startAgain, undefined);
    answer = normal;
    assert.equal((await act(ashaToken, "open", { startAgain: true })).status, 200);
    assert.equal(launches.at(-1).body.startAgain, true);
});

test("the browser's notifications: passed on for this member only, and stopped at any time", async (t) => {
    if (!up) return t.skip("no MongoDB");
    const push = (tok, body) => member("POST", "/me/connect/push", tok, body);
    const subscription = { endpoint: "https://fcm.googleapis.com/fcm/send/demo", keys: { p256dh: "demo-p256dh-key-0123456789", auth: "demo-auth-0123" } };
    pushAnswer = () => [200, { available: true, key: "demo-public-key", on: true, secret: "x" }];
    const r = await push(ashaToken, { action: "start", subscription: { ...subscription, more: 1 }, browser: "Chrome", externalUserId: String(ravi) });
    assert.deepEqual(r.body.data, { available: true, key: "demo-public-key", on: true });
    assert.deepEqual(launches.at(-1), { path: "/api/v1/panel-network/push", auth: `Bearer ${KEY}`, body: { action: "start", externalUserId: String(asha), browser: "Chrome", subscription } });
    const n = launches.length;
    assert.equal((await push(teenToken, { action: "key" })).body.data.available, false);
    assert.equal((await push(ashaToken, { action: "all" })).status, 400);
    assert.equal((await push(undefined, { action: "key" })).status, 401);
    assert.equal(launches.length, n);
    await push(ashaToken, { action: "stop", endpoint: subscription.endpoint });
    assert.deepEqual(launches.at(-1).body, { action: "stop", externalUserId: String(asha), endpoint: subscription.endpoint });
    pushAnswer = () => [500, {}];
    assert.equal((await push(ashaToken, { action: "key" })).status, 424, "never said to be on when it is not");
});

test("the worker: a dashboard in sight is told, otherwise the browser shows it, and a click opens that chat", async (t) => {
    if (!up) return t.skip("no MongoDB");
    const file = await getFile("/connect-push/sw.js");
    assert.equal(file.status, 200);
    assert.match(file.type, /javascript/);
    assert.ok(!file.text.includes(KEY));
    assert.equal((await getFile("/connect-push/icon.png")).type, "image/png");
    assert.equal((await getFile("/connect-push/other.js")).status, 404);

    const on = {}, shown = [], opened = [], stored = [];
    let windows = [];
    const win = (visibilityState, dashboard) => ({ visibilityState, got: [], focused: 0, focus() { this.focused++; }, postMessage(m, [port]) { this.got.push(m); if (dashboard) port.postMessage(true); port.close?.(); } });
    const self = { addEventListener: (k, f) => { on[k] = f; }, clients: { matchAll: async () => windows, openWindow: async (u) => opened.push(u) }, registration: { showNotification: async (title, o) => shown.push({ title, ...o }) } };
    const { runInNewContext } = await import("node:vm");
    runInNewContext(file.text, { self, URL, MessageChannel, Response, setTimeout, encodeURIComponent, caches: { open: async () => ({ put: async (k, v) => stored.push(await v.text()) }) } });
    const run = async (kind, event) => { let work; on[kind]({ ...event, waitUntil: (p) => { work = p; } }); await work; };
    const payload = { title: "Mira Demo", body: "Sent you a message", url: "/app?c=abc&m=def", tag: "abc", at: "2026-12-29T03:00:00.000Z", icon: "/v1/avatars/a/b", sound: null };
    const push = (p) => run("push", { data: { json: () => p } });

    windows = [win("visible", true)];
    await push(payload);
    assert.equal(windows[0].got[0].type, "sampconnect:news");
    assert.equal(shown.length, 0);
    windows = [win("visible", false), win("hidden", true)]; // a page of the site without the dashboard, and a dashboard out of sight
    await push(payload);
    assert.equal(shown.length, 1);
    assert.equal(shown[0].title, "Mira Demo");
    assert.equal(shown[0].icon, `${save().url}/api/v1/avatars/a/b`);
    assert.equal(shown[0].silent, true);
    assert.equal(shown[0].data.link, payload.url);
    assert.deepEqual(stored, [payload.at]);
    windows = [];
    await push({ ...payload, url: "https://elsewhere.example/", icon: "https://elsewhere.example/x.png", sound: "pop" });
    assert.equal(shown[1].data.link, "");
    assert.match(shown[1].icon, /icon\.png$/);
    assert.equal(shown[1].silent, false);

    const click = (link) => run("notificationclick", { notification: { close() {}, data: { link } } });
    await click(payload.url);
    assert.ok(opened[0].startsWith("/member/") && opened[0].endsWith(`o=${encodeURIComponent(payload.url)}`));
    windows = [win("hidden", true)];
    await click(payload.url);
    assert.equal(windows[0].focused, 1);
    assert.equal(windows[0].got[0].link, payload.url);
    assert.equal(opened.length, 1);
});

test("a teen: closed until the parent says yes on the page behind the mail's link", async (t) => {
    if (!up) return t.skip("no MongoDB");
    await parentReady();
    let s = await state(teenToken);
    assert.equal(s.state, "guardian");
    assert.equal(s.notice, null);
    assert.equal(s.guardian.canAsk, true);
    assert.ok(!JSON.stringify(s).includes(PARENT), "the parent's address is masked");
    const before = launches.length;
    assert.equal((await act(teenToken, "open")).status, 403);
    assert.equal(launches.length, before, "Connect is not even asked");
    assert.equal((await act(teenToken, "ok")).status, 403, "a teen cannot answer the adults' notice");

    await call("PUT", "/connect/settings", save({ guardianMails: false }));
    assert.equal((await state(teenToken)).guardian.canAsk, false);
    assert.equal((await act(teenToken, "ask")).status, 409);
    assert.equal(mails.length, 0, "no mail while MADP has them off");
    await call("PUT", "/connect/settings", save());

    mailWorks = false;
    assert.equal((await act(teenToken, "ask")).status, 424);
    assert.equal((await state(teenToken)).guardian.canAsk, true, "a mail that did not go is not counted");
    mailWorks = true;
    const two = await Promise.all([act(teenToken, "ask"), act(teenToken, "ask")]);
    assert.deepEqual(two.map((r) => r.status).sort(), [200, 409], "two presses, one mail");
    assert.equal(mails.length, 1);
    assert.equal(mails[0].to, PARENT);
    assert.ok(!JSON.stringify(two).includes("connect-parent"), "the teen never gets the link");
    assert.equal((await act(teenToken, "ask")).status, 409);

    const tok = tokenIn(mails[0]);
    assert.ok(!JSON.stringify(await answers().find().toArray()).includes(tok), "only a hash is stored");
    const shown = await parent("GET", tok);
    assert.equal(shown.status, 200);
    assert.match(shown.text, /May Tara use SampConnect\?/);
    assert.equal((await state(teenToken)).state, "guardian", "opening the link answers nothing");
    assert.equal((await parent("GET", "x".repeat(43))).status, 404);
    assert.equal((await parent("POST", "x".repeat(43), "yes")).status, 404);

    assert.match(shown.text, /SampConnect Terms and Conditions/);
    assert.match(mails[0].content, /<img src="https:\/\/[^"]+-mark\.png"/, "the panel's own logo");
    assert.ok((await call("GET", "/connect/members")).body.data.items.at(-1).askedAt, "MADP sees that the mail went");
    assert.equal((await parent("POST", tok, "yes", { v: SAM_TERMS_VERSION })).status, 400, "no yes without the tick");
    assert.equal((await parent("POST", tok, "yes", { v: "2020-01-01", agree: "1" })).status, 409, "nor for an older text");
    assert.equal((await state(teenToken)).state, "guardian");

    assert.equal((await parent("POST", tok, "yes")).status, 200);
    assert.equal((await state(teenToken)).state, "open");
    assert.equal((await act(teenToken, "open")).status, 200);
    assert.equal(launches.at(-1).body.terms.version, SAM_TERMS_VERSION, "the parent agreed, so the teen is not asked again");

    // a new version of the Terms asks the parent again
    await answers().updateOne({ user: tara }, { $set: { guardianTermsVersion: "2020-01-01" } });
    s = await state(teenToken);
    assert.equal(s.state, "guardian");
    assert.equal(s.guardian.newTerms, true);
    assert.equal((await act(teenToken, "open")).status, 403);
    assert.match((await parent("GET", tok)).text, /The Terms have changed/);
    assert.equal((await parent("POST", tok, "yes")).status, 200);
    assert.equal((await state(teenToken)).state, "open");

    assert.equal((await parent("POST", tok, "no")).status, 200);
    s = await state(teenToken);
    assert.equal(s.state, "guardian");
    assert.equal(s.guardian.declined, true);
    assert.equal(s.guardian.canAsk, false, "a no is not asked again");
    assert.equal((await act(teenToken, "open")).status, 403);
    const row = (await call("GET", "/connect/members")).body.data.items.at(-1);
    assert.ok(row.guardianConsentAt && row.guardianDeclinedAt, "MADP gets both dates");

    await answers().updateOne({ user: tara }, { $unset: { guardianConsentAt: 1, guardianDeclinedAt: 1 }, $set: { askedAt: new Date(Date.now() - 15 * 24 * 3600 * 1000) } });
    assert.equal((await parent("POST", tok, "yes")).status, 410, "an old link cannot say yes");
    assert.equal((await parent("POST", tok, "no")).status, 200, "but can always say no");
});

test("the team asks a parent from MADP, and the page offers the parent SampConnect of their own", async (t) => {
    if (!up) return t.skip("no MongoDB");
    await answers().deleteMany({ user: tara });
    const ask = (members, more = {}) => call("POST", "/connect/guardian-mails", { members: members.map(String), dryRun: false, reason: "Demo reason", ...more });
    const one = async (more) => (await ask([tara], more)).body.data.items[0].result;
    const weekAgo = () => answers().updateOne({ user: tara }, { $set: { askedAt: new Date(Date.now() - 8 * 24 * 3600 * 1000) } });
    const sent = mails.length;

    assert.equal((await ask([])).status, 400);
    assert.equal((await ask([tara], { reason: "" })).status, 400, "a reason is needed to send");
    assert.equal((await ask(Array(51).fill(tara))).status, 400);
    const plan = (await ask([tara, asha, "a".repeat(24)], { dryRun: true })).body.data;
    assert.deepEqual(Object.fromEntries(plan.items.map((i) => [i.id, i.result])), { [tara]: "ready", [asha]: "unknown", ["a".repeat(24)]: "unknown" });
    await call("PUT", "/connect/settings", save({ guardianMails: false }));
    assert.equal(await one(), "closed");
    await call("PUT", "/connect/settings", save());
    mailWorks = false;
    assert.equal(await one(), "failed");
    mailWorks = true;
    assert.equal(mails.length, sent, "nobody got anything so far");

    assert.equal(await one(), "sent", "a mail that did not go is not counted");
    assert.equal(mails.length, sent + 1);
    assert.equal(mails.at(-1).to, PARENT);
    assert.match(mails.at(-1).content, /And SampConnect for you\?/);
    assert.equal(await one(), "wait", "not again within a week");
    await weekAgo(); assert.equal(await one(), "sent");
    await weekAgo(); assert.equal(await one(), "sent");
    await weekAgo(); assert.equal(await one(), "limit", "three in all");

    // their own SampConnect: a question of its own, which says nothing about the teen
    const tok = tokenIn(mails.at(-1));
    await answers().updateOne({ user: tara }, { $set: { askedAt: new Date() } });
    assert.match((await parent("GET", tok)).text, /SampConnect for you \(optional\)/);
    const member = Boolean(await db.collection("User").findOne({ mail: PARENT }));
    const go = await parent("POST", tok, "join");
    assert.equal(go.status, 303);
    assert.match(go.location, member ? /^\/member\// : /^\/(join\/|sign-up)$/);
    assert.equal((await state(teenToken)).state, "guardian", "joining is no yes for the teen");
    const row = (await call("GET", "/connect/members")).body.data.items.at(-1);
    assert.ok(row.parentJoinAt && !row.guardianConsentAt);
    await call("PUT", "/connect/settings", save({ access: { ...save().access, types: [TEEN] } }));
    assert.doesNotMatch((await parent("GET", tok)).text, /SampConnect for you/, "not while it is closed to adults");
    await call("PUT", "/connect/settings", save());

    assert.equal((await parent("POST", tok, "yes")).status, 200);
    assert.equal(mails.length, sent + 3, "the link is in their mail already");
    assert.equal(await one(), "yes");
    await parent("POST", tok, "no");
    assert.equal(await one(), "no", "a no is never asked again");
});

test("right after the panel's own consent the parent gets the same page without an e-mail, and a receipt after a yes", async (t) => {
    if (!up) return t.skip("no MongoDB");
    const { parentLink } = await import("../app/member/connect.js");
    assert.equal(await parentLink(ORIGIN, tara), null, "they said no before");
    await answers().deleteMany({ user: tara });
    const sent = mails.length;
    assert.equal(await parentLink(ORIGIN, asha), null, "not for an adult");
    await call("PUT", "/connect/settings", save({ access: { ...save().access, types: [CATEGORY] } }));
    assert.equal(await parentLink(ORIGIN, tara), null, "not while teens are off");
    await call("PUT", "/connect/settings", save());
    const tok = (await parentLink(ORIGIN, tara)).match(/^\/api\/v1\/connect-parent\?t=([\w-]{43})$/)[1];
    assert.equal(mails.length, sent);
    assert.equal((await parent("POST", tok, "yes")).status, 200);
    assert.equal((await state(teenToken)).state, "open");
    assert.equal(mails.length, sent + 1);
    assert.equal(mails.at(-1).to, PARENT);
    assert.equal(tokenIn(mails.at(-1)), tok, "the receipt holds the link that takes it back");
    assert.equal(await parentLink(ORIGIN, tara), null);
});

test("without the panel's own guardian consent a teen's yes for Connect does not open it", async (t) => {
    if (!up) return t.skip("no MongoDB");
    await answers().updateOne({ user: tara }, { $set: { guardianConsentAt: new Date(), guardianTermsVersion: SAM_TERMS_VERSION }, $unset: { guardianDeclinedAt: 1 } });
    assert.equal((await state(teenToken)).state, "open");
    await parentGone();
    assert.equal((await state(teenToken)).state, "guardian");
    assert.equal((await act(teenToken, "open")).status, 403);
});

test("who may use it is MADP's decision: country, member type, a mix, and single members; nothing is left of it for the others", async (t) => {
    if (!up) return t.skip("no MongoDB");
    const users = db.collection("User");
    const lives = (country) => users.updateOne({ _id: asha }, { $set: { address: [{ country }] } });
    const access = (more = {}) => ({ types: [CATEGORY], countriesOff: [], noCountry: true, rules: [], members: { on: [], off: [] }, ...more });
    const put = async (a, more = {}) => { const r = await call("PUT", "/connect/settings", save({ key: KEY, categories: [CATEGORY], access: a, ...more })); assert.equal(r.status, 200, JSON.stringify(r.body)); return r.body.data; };
    const shows = async (tok = ashaToken) => (await state(tok)).show;
    const rule = (allow, countries, categories = []) => ({ allow, countries, categories });
    for (const wrong of [{ countriesOff: ["china"] }, { rules: [{ allow: "yes", countries: [], categories: [] }] }, { noCountry: 1 }, { types: "all" }, { members: { on: ["a b"], off: [] } }])
        assert.equal((await call("PUT", "/connect/settings", save({ key: KEY, access: access(wrong) }))).status, 400, JSON.stringify(wrong));

    await lives("China");
    assert.deepEqual((await put(access({ countriesOff: ["CN"], members: { on: [String(ravi)], off: [] } }))).access.members, { on: 1, off: 0 });
    assert.equal(await shows(), false);
    const before = launches.length;
    for (const action of ["open", "seen", "ok", "no", "terms"]) assert.equal((await act(ashaToken, action, { accepted: true })).status, 404, action);
    assert.deepEqual((await member("GET", "/me/connect/news", ashaToken)).body.data, { items: [] });
    assert.deepEqual((await member("GET", "/me/connect/terms", ashaToken)).body.data, { needed: false });
    assert.equal((await member("POST", "/me/connect/push", ashaToken, { action: "start", subscription: {} })).body.data.available, false);
    assert.equal(launches.length, before, "SampConnect is not even asked");
    assert.equal(await shows(raviToken), true);
    for (const country of ["cn", "India", "usa"]) { await lives(country); assert.equal(await shows(), country !== "cn", country); }

    // the most exact rule comes first and wins over the country and the type
    await lives("GB");
    await put(access({ countriesOff: ["GB"], rules: [rule(true, ["GB"], [CATEGORY])] }));
    assert.equal(await shows(), true);
    await put(access({ rules: [rule(false, ["GB", "IN"], [CATEGORY])] }));
    assert.equal(await shows(), false);
    await put(access({ rules: [rule(true, [], ["another type"])] }), { categories: [] });
    assert.equal(await shows(), false);
    await put(access({ rules: [rule(true, ["GB"])] }), { categories: [] });
    assert.equal(await shows(), true);
    // no country on the profile
    await users.updateOne({ _id: asha }, { $unset: { address: "" } });
    await put(access({ noCountry: false }));
    assert.equal(await shows(), false);
    // single members; a teen stays out whatever is sent
    await put(access({ noCountry: false, members: { on: [String(asha), String(tara)], off: [String(ravi)] } }));
    assert.deepEqual([await shows(), await shows(raviToken), await shows(teenToken)], [true, false, false]);
    // a MADP from before sends no access: the types alone decide, as they did
    await put(undefined);
    assert.deepEqual([await shows(), await shows(raviToken)], [true, true]);
});

test("teens are off until MADP switches a teen type on by name, and then a wider rule or a single yes still opens nothing", async (t) => {
    if (!up) return t.skip("no MongoDB");
    await db.collection("TeenRegistration").updateOne({ teen: tara }, { $set: { status: "active" } });
    await answers().updateOne({ user: tara, origin: ORIGIN }, { $set: { guardianConsentAt: new Date(), guardianTermsVersion: SAM_TERMS_VERSION, changedAt: new Date() }, $unset: { guardianDeclinedAt: 1 } }, { upsert: true });
    const lives = (country) => db.collection("User").updateOne({ _id: tara }, { $set: { address: [{ country }] } });
    await lives("India");
    const access = (more = {}) => ({ types: [CATEGORY, TEEN], countriesOff: [], noCountry: true, rules: [], members: { on: [], off: [] }, ...more });
    const put = (a, categories = [CATEGORY]) => call("PUT", "/connect/settings", save({ key: KEY, categories, access: a }));
    const shows = async () => (await state(teenToken)).show;
    const nothing = async (why) => {
        const before = launches.length, mailed = mails.length;
        assert.deepEqual(await state(teenToken), { show: false }, why);
        for (const action of ["seen", "ok", "no", "ask", "terms", "open"]) assert.equal((await act(teenToken, action, { accepted: true })).status, 404, action);
        assert.deepEqual((await member("GET", "/me/connect/news", teenToken)).body.data, { items: [] });
        assert.deepEqual((await member("GET", "/me/connect/terms", teenToken)).body.data, { needed: false });
        assert.equal((await member("POST", "/me/connect/push", teenToken, { action: "start", subscription: {} })).body.data.available, false);
        assert.deepEqual([launches.length, mails.length], [before, mailed], "nobody is asked, and no mail goes out");
    };
    await put(access({ types: [CATEGORY] }));
    await nothing("off, also with a parent's yes from before");
    await put(undefined, [CATEGORY, TEEN]);
    await nothing("a MADP from before 1.21.0 can't open it for teens");
    await put(access({ rules: [{ allow: true, countries: ["IN"], categories: [] }], members: { on: [String(tara)], off: [] } }));
    await nothing("neither can a rule that does not name teens, or a single member's yes");

    await put(access({ rules: [{ allow: true, countries: ["IN"], categories: [TEEN] }] }));
    assert.equal(await shows(), true, "on for teens in India only");
    await lives("Spain");
    assert.equal(await shows(), false);
    await put(access({ countriesOff: ["IN"] }), [CATEGORY, TEEN]);
    assert.deepEqual([await shows(), (await state(teenToken)).state], [true, "open"]);
    await lives("India");
    assert.equal(await shows(), false, "a closed country is closed for teens too");
    await put(access({ members: { on: [], off: [String(tara)] } }), [CATEGORY, TEEN]);
    assert.equal(await shows(), false);

    // an old link of the parent: no yes while it is off, but always a no
    const link = "p".repeat(43);
    await answers().updateOne({ user: tara, origin: ORIGIN }, { $set: { askedAt: new Date(), tokenHash: crypto.createHash("sha256").update(link).digest("hex") }, $unset: { guardianConsentAt: 1 } });
    await put(access({ types: [CATEGORY] }));
    assert.equal((await parent("GET", link)).status, 410);
    assert.equal((await parent("POST", link, "yes")).status, 410);
    assert.equal((await answers().findOne({ user: tara })).guardianConsentAt, undefined);
    assert.equal((await parent("POST", link, "no")).status, 200);
});

test("switching off closes it at once; deleting a member for good deletes the answers", async (t) => {
    if (!up) return t.skip("no MongoDB");
    await call("PUT", "/connect/settings", save({ live: false }));
    assert.deepEqual(await state(ashaToken), { show: false });
    assert.equal((await act(ashaToken, "open")).status, 404);
    const { forget } = await import("../app/member/connect.js");
    await forget(ORIGIN, ravi);
    assert.equal(await answers().countDocuments({ user: ravi }), 0);
});

test("a member's photo is in the changes feed, for their SampConnect profile", async () => {
    const { memberProjection, toMember } = await import("../app/utils/changesFeed.js");
    assert.match(memberProjection(), /\bprofilePicture\b/);
    assert.equal(toMember({ _id: "a", profilePicture: "/storage/1/images/a.webp" }).profilePicture, "/storage/1/images/a.webp");
    assert.equal(toMember({ _id: "a" }).profilePicture, null);
});

test("nothing earned in SampConnect can reach a member's survey rewards", async () => {
    const { readFile } = await import("node:fs/promises");
    for (const file of ["connect.js", "connectPanel.js", "connectWorker.js"]) {
        const code = await readFile(new URL(`../app/member/${file}`, import.meta.url), "utf8");
        assert.doesNotMatch(code, /reward(Transaction|History|Claim|Point)|wallet|redeem|points\s*[:=]/i, file);
    }
    const { SAM_TERMS } = await import("../app/member/samTerms.js");
    assert.ok(SAM_TERMS.some((t) => t.id === "rewards"));
});

/* New surveys and profiles of this panel, for the bell and for SampConnect in the dashboard (contract 1.22.0, member/panelNews.js) */
const panelNews = async (tok) => {
    const { forgetPanelNews } = await import("../app/member/panelNews.js");
    forgetPanelNews();
    return (await member("GET", "/me/connect/panel", tok)).body.data;
};
const OFF = { on: false, panel: null, items: [] };
const stamp = (at = new Date(), more = {}) => ({ origin: ORIGIN, isActive: true, isDeleted: false, createdAt: at, updatedAt: at, ...more });
const survey = (slug, category, at) => db.collection("Survey").insertOne({ ...stamp(at), slug, name: `Living with ${slug}`, category, source: "internal", status: "active", loi: 5, points: 100, link: "https://survey.example.test/x" });
const invite = (user, slug, at) => db.collection("Response").insertOne({ ...stamp(at), user, survey: { slug, name: `Living with ${slug}` }, status: "invited", source: "internal", points: 100 });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

test("new surveys and profiles are told only after MADP switches it on, as numbers without a name", async (t) => {
    if (!up) return t.skip("no MongoDB");
    await survey("zz-old", CATEGORY);
    await invite(asha, "zz-old");
    await call("PUT", "/connect/settings", save({ key: KEY }));
    assert.deepEqual(await panelNews(ashaToken), OFF, "off until MADP says so");
    assert.equal((await call("PUT", "/connect/settings", save({ news: { adults: "yes" } }))).status, 400);
    await wait(20);
    const saved = await call("PUT", "/connect/settings", save({ news: { adults: true, teens: false } }));
    assert.deepEqual(saved.body.data.news, { adults: true, teens: false });
    let news = await panelNews(ashaToken);
    assert.deepEqual([news.on, news.items], [true, []], "what was there before the switch is not news");

    await wait(20);
    const sent = launches.length;
    await survey("zz-diabetes", CATEGORY);
    await invite(asha, "zz-diabetes");
    news = await panelNews(ashaToken);
    assert.deepEqual(news.items.map((i) => [i.kind, i.count]), [["survey", 1]]);
    assert.ok(Date.now() - Date.parse(news.items[0].at) < 60_000);
    assert.doesNotMatch(JSON.stringify(news), /diabetes|living|survey\.example/i);
    assert.equal(news.panel, "MyFrequentRewards", "the health panel is never named");
    assert.equal(launches.length, sent, "SampConnect's server is told nothing");

    // MADP saves something else, also a MADP that doesn't know the switch: it stays on and nothing is lost
    await call("PUT", "/connect/settings", save({ news: { adults: true, teens: false }, noticeDays: 10 }));
    await call("PUT", "/connect/settings", save());
    assert.equal((await panelNews(ashaToken)).items.length, 1);
    // answered: no news any more
    await db.collection("Response").updateOne({ user: asha, "survey.slug": "zz-diabetes" }, { $set: { status: "complete" } });
    assert.deepEqual((await panelNews(ashaToken)).items, []);
    // closed before they came
    await survey("zz-closed", CATEGORY);
    await invite(asha, "zz-closed");
    await db.collection("Survey").updateOne({ slug: "zz-closed" }, { $set: { status: "closed" } });
    assert.deepEqual((await panelNews(ashaToken)).items, []);
    // a partner's survey sent by MADP, with a link of the member's own
    await db.collection("PartnerSurvey").insertOne({ ...stamp(), user: asha, key: "zz-card", name: "Living with asthma", status: "open", minutes: 5, points: 100, link: "https://partner.example.test/own", closesAt: null });
    news = await panelNews(ashaToken);
    assert.deepEqual(news.items.map((i) => [i.kind, i.count]), [["survey", 1]]);
    assert.doesNotMatch(JSON.stringify(news), /asthma|partner/i);
    await db.collection("PartnerSurvey").deleteMany({ key: "zz-card" });
});

test("a profile made in MADP is news from the day it is switched on, for members who can fill it in", async (t) => {
    if (!up) return t.skip("no MongoDB");
    const { createProfile, updateProfile } = await import("../app/admin/qb.js");
    await db.collection("Question").insertOne({ ...stamp(), name: "zz-pets", label: "Pets", type: "text", category: [CATEGORY], parent: null });
    const { id } = await createProfile(ORIGIN, { slug: "zz-pets-profile", name: "Demo pets", category: CATEGORY });
    await db.collection("Profile").updateOne({ slug: "zz-pets-profile" }, { $set: { createdAt: new Date(Date.now() - 90 * 24 * 60 * 60 * 1000) } }); // it waited, switched off
    await updateProfile(ORIGIN, id, { pages: [["Pets", "zz-pets"]] });
    assert.deepEqual((await panelNews(ashaToken)).items, []);
    await updateProfile(ORIGIN, id, { isActive: true, isPrimary: true });
    let news = await panelNews(ashaToken);
    assert.deepEqual(news.items.map((i) => [i.kind, i.count]), [["profile", 1]]);
    assert.doesNotMatch(JSON.stringify(news), /pets/i);
    const opened = (await db.collection("Profile").findOne({ slug: "zz-pets-profile" })).openedAt;
    await updateProfile(ORIGIN, id, { isActive: false });
    assert.deepEqual((await panelNews(ashaToken)).items, []);
    await updateProfile(ORIGIN, id, { isActive: true });
    assert.deepEqual((await db.collection("Profile").findOne({ slug: "zz-pets-profile" })).openedAt, opened, "off and on again is not new");
    // an old profile, from before this field
    await db.collection("Profile").updateOne({ slug: "zz-pets-profile" }, { $unset: { openedAt: 1 } });
    await updateProfile(ORIGIN, id, { isActive: false });
    await updateProfile(ORIGIN, id, { isActive: true });
    assert.deepEqual((await panelNews(ashaToken)).items, []);
    await db.collection("Profile").updateOne({ slug: "zz-pets-profile" }, { $set: { openedAt: new Date() } });
    await db.collection("Answer").insertOne({ ...stamp(), user: String(asha), question: "zz-pets", answer: ["cat"] });
    assert.deepEqual((await panelNews(ashaToken)).items, [], "filled in");
});

test("teens have a switch of their own and need their parent's yes", async (t) => {
    if (!up) return t.skip("no MongoDB");
    await db.collection("TeenRegistration").updateOne({ teen: tara }, { $set: { status: "active" } }); // the parent said yes again
    await survey("zz-teen", TEEN);
    assert.deepEqual(await panelNews(teenToken), OFF, "the switch for adults opens nothing for teens");
    await wait(20);
    await call("PUT", "/connect/settings", save({ news: { adults: false, teens: true } }));
    assert.deepEqual(await panelNews(ashaToken), OFF);
    await wait(20);
    await survey("zz-teen-two", TEEN);
    await invite(tara, "zz-teen-two");
    assert.deepEqual((await panelNews(teenToken)).items.map((i) => [i.kind, i.count]), [["survey", 1]]);
    await parentGone();
    assert.deepEqual(await panelNews(teenToken), OFF);
});

test("the team can open the e-mails the panel sent, without their links and codes (contract 1.27.0)", async (t) => {
    if (!up) return t.skip("no MongoDB");
    const { sendMail } = await import("../app/utils/index.js");
    const { hideSecrets, forget } = await import("../app/member/sentMail.js");
    const bodies = () => db.collection("SentMailBody"), rows = () => db.collection("SentMail");
    const settle = async (n) => { for (let i = 0; i < 50 && (await rows().countDocuments({ subject: /^Demo/ })) < n; i++) await new Promise((r) => setTimeout(r, 20)); await new Promise((r) => setTimeout(r, 50)); };
    const head = { origin: ORIGIN, "content-type": "application/json" };
    const html = `<html><body><script>x()</script><h1>Hello Asha</h1><p>You have 1500 points.</p><img src="https://demo.invalid/logo.png?u=1" width="40"><img src="https://demo.invalid/o.gif" width="1" height="1"><a href="https://demo.invalid/verify?otp=abc123secret" onclick="y()">Verify</a><p>Or open https://demo.invalid/verify?otp=abc123secret</p><p>Your code is 482913</p></body></html>`;
    await sendMail(head, "Asha@Example.invalid", "Demo one", html);
    await sendMail(head, [PARENT], "Demo for the parent", "<p>About Tara</p>");
    await sendMail(head, `support@${ORIGIN.replace("www.", "")}`, "Demo to our own team", "<p>x</p>");
    mailWorks = false; await sendMail(head, "asha@example.invalid", "Demo failed", "<p>x</p>").catch(() => {}); mailWorks = true;
    await settle(3);

    const list = async (id, more = "") => (await call("GET", `/members/${id}/mails${more}`)).body.data;
    const mine = await list(asha);
    assert.deepEqual(mine.items.map((m) => [m.subject, m.ok]), [["Demo failed", false], ["Demo one", true]]);
    assert.equal(mine.total, 2);
    assert.ok(!JSON.stringify(mine).includes("asha@example.invalid"), "the address is masked");
    const one = (await call("GET", `/members/${asha}/mails/${mine.items[1].id}`)).body.data;
    assert.match(one.html, /Hello Asha/);
    assert.match(one.html, /You have 1500 points\./);
    assert.match(one.html, /logo\.png"/);
    for (const gone of ["abc123secret", "482913", "<script", "onclick", "o.gif", "u=1"]) assert.ok(!one.html.includes(gone), gone);
    assert.ok(!JSON.stringify(await rows().find().toArray()).includes("example.invalid"), "no address is saved");

    // somebody else's mail, or another panel's member, opens nothing
    assert.equal((await call("GET", `/members/${ravi}/mails/${mine.items[1].id}`)).status, 404);
    assert.equal((await list(ravi)).items.filter((m) => /^Demo/.test(m.subject)).length, 0);
    assert.equal((await call("GET", `/members/${"a".repeat(24)}/mails`)).status, 404);
    await parentReady().catch((e) => assert.equal(e.code, 11000, "the parent is there from the tests before"));
    await db.collection("TeenRegistration").updateOne({ teen: tara }, { $set: { status: "active" } });
    const theirs = (await list(tara, "?who=parent")).items.filter((m) => /^Demo/.test(m.subject));
    assert.deepEqual(theirs.map((m) => m.subject), ["Demo for the parent"]);

    // the content goes after 180 days, the line stays
    await bodies().deleteOne({ _id: new mongoose.Types.ObjectId(mine.items[1].id) });
    assert.equal((await call("GET", `/members/${asha}/mails/${mine.items[1].id}`)).body.data.html, null);
    const ttl = (await bodies().indexes()).find((i) => i.expireAfterSeconds);
    assert.equal(ttl?.expireAfterSeconds, 180 * 86400);
    await forget(ORIGIN, "asha@example.invalid");
    assert.equal((await list(asha)).total, 0);
    assert.equal(hideSecrets("<p>Plain words, 3 surveys and 2500 points</p>"), "<p>Plain words, 3 surveys and 2500 points</p>");
});
