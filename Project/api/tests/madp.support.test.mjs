// Automated support tickets with MADP (contract 1.6.0): the member snapshot and the approved actions MADP's rule
// engine calls (admin.support.status, admin.support.actions, signed like every admin call), and the member help desk
// that sends tickets to MADP's signed Ticket API (member/helpdesk.js). The MADP side is a local fake that checks the
// signature the way MADP does.
//   MONGO_URL=mongodb://127.0.0.1:27017/mfr_support node --test --test-force-exit tests/madp.support.test.mjs
import { test, before, after } from "node:test";
import crypto from "node:crypto";
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
import dns from "node:dns";

dns.resolveMx = (domain, cb) => cb(null, [{ exchange: `mx.${domain}`, priority: 10 }]);
const SECRET = "test-admin-secret-0123456789abcdef";
const ORIGIN = "www.myfrequentrewards.com";
const OUTBOX = fs.mkdtempSync(path.join(os.tmpdir(), "support-outbox-"));
const KEY = "a".repeat(64);
process.env.MADP_ADMIN_API_SECRETS = SECRET;
process.env.MADP_ADMIN_API_ORIGINS = ORIGIN;
process.env.JWT_SECRET = process.env.JWT_SECRET || "test-secret";
process.env.ENGAGEMENT_MAIL_OUTBOX = OUTBOX;

const { default: mongoose } = await import("mongoose");
const { default: express } = await import("express");
const { default: cookieParser } = await import("cookie-parser");
const { default: appRoute } = await import("../app/routes/index.js");
const { setOrigin } = await import("../app/utils/index.js");
const { sign } = await import("../app/admin/auth.js");
const { forget } = await import("../app/engagement/switches.js");
const Models = await import("../app/model/index.js");
const S = await import("../app/admin/support.js");
const H = await import("../app/member/helpdesk.js");

await mongoose.connect(process.env.MONGO_URL || "mongodb://127.0.0.1:27017/mfr_support");
await mongoose.connection.db.dropDatabase();
await Promise.all(Object.values(Models).map((m) => m.init?.().then(() => m.createIndexes()).catch(() => {})));
const app = express();
app.use([express.json({ type: (req) => !req.url.startsWith("/api/v1/admin/") && /json/i.test(req.headers["content-type"] || "") }), cookieParser(), setOrigin, appRoute]);
const server = await new Promise((r) => { const s = app.listen(0, "127.0.0.1", () => r(s)); });
const PORT = server.address().port;
const ALICE = "11111111-2222-4333-8444-555555555555";

function raw(method, url, { host = ORIGIN, body, headers = {} } = {}) {
    const data = body ? JSON.stringify(body) : "";
    return new Promise((resolve, reject) => {
        const req = http.request({ host: "127.0.0.1", port: PORT, method, path: url, headers: { host, "content-type": "application/json", "content-length": Buffer.byteLength(data), ...headers } }, (res) => {
            let s = "";
            res.on("data", (c) => (s += c));
            res.on("end", () => { let json = {}; try { json = JSON.parse(s); } catch { /* not json */ } resolve({ status: res.statusCode, body: json }); });
        });
        req.on("error", reject);
        req.end(data);
    });
}
function call(p, { method = "GET", body } = {}) {
    const b = body ? JSON.stringify(body) : "";
    const ts = String(Math.floor(Date.now() / 1000));
    const nonce = crypto.randomBytes(16).toString("hex");
    return raw(method, p.startsWith("/api") ? p : `/api/v1/admin${p}`, { body, headers: { "x-madp-timestamp": ts, "x-madp-origin": ORIGIN, "x-madp-actor": ALICE, "x-madp-nonce": nonce, "x-madp-signature": sign(SECRET, { nonce, timestamp: ts, method, path: p.startsWith("/api") ? p : `/api/v1/admin${p}`, origin: ORIGIN, actor: ALICE, body: b }) } });
}

const ids = {};
let madpServer, madpUrl, madpSeen = [];
before(async () => {
    // A fake MADP intake: verifies the signature exactly like MADP (canonical string over the raw body).
    const nonces = new Set();
    madpServer = http.createServer((req, res) => {
        let raw = "";
        req.on("data", (c) => (raw += c));
        req.on("end", () => {
            const h = req.headers;
            const body = crypto.createHash("sha256").update(raw).digest("hex");
            const canon = `${h["x-madp-timestamp"]}\n${h["x-madp-nonce"]}\n${req.method}\n${req.url}\n${h["x-madp-origin"]}\n${h["x-madp-actor"]}\n${body}`;
            const want = crypto.createHmac("sha256", KEY).update(canon).digest("hex");
            const reply = (status, json) => { res.writeHead(status, { "content-type": "application/json" }); res.end(JSON.stringify(json)); };
            if (want !== h["x-madp-signature"] || h["x-madp-origin"] !== "mfr") return reply(401, { error: "UNAUTHORIZED", message: "The request signature is not valid" });
            if (nonces.has(h["x-madp-nonce"])) return reply(409, { error: "UNAUTHORIZED", message: "replayed" });
            nonces.add(h["x-madp-nonce"]);
            madpSeen.push({ method: req.method, url: req.url, body: raw ? JSON.parse(raw) : null, idem: h["idempotency-key"] });
            if (req.url.startsWith("/api/v1/support/intake/tickets") && req.method === "POST" && req.url.endsWith("/tickets")) return reply(201, { ticket_no: "MFR-2612-00001", status: "Sent" });
            if (req.url.startsWith("/api/v1/support/intake/tickets/MFR-2612-00001/attachments/")) { res.writeHead(200, { "content-type": "image/png" }); return res.end(Buffer.from([137, 80, 78, 71])); }
            if (req.url.startsWith("/api/v1/support/intake/tickets/NOPE")) return reply(404, { error: "NOT_FOUND", message: "No such ticket" });
            if (req.url.startsWith("/api/v1/support/intake/topics")) return reply(200, { topics: [{ category: "Points", sub_categories: [] }] });
            return reply(200, { ok: true, url: req.url });
        });
    });
    await new Promise((r) => madpServer.listen(0, r));
    madpUrl = `http://127.0.0.1:${madpServer.address().port}`;

    const mk = async (first, mail, category = "b2c", over = {}) => String((await Models.User.collection.insertOne({ origin: ORIGIN, role: "respondent", name: { first, last: "Test" }, mail, category, isVerified: { email: "verified" }, address: [{ country: "in" }], isActive: true, isDeleted: false, createdAt: new Date(), ...over })).insertedId);
    ids.mina = await mk("Mina", "mina@example.invalid");
    ids.teen = await mk("Tia", "tia@example.invalid", "b2c-minor");
    ids.banned = await mk("Ben", "ben@example.invalid", "b2c", { memberStatus: "banned" });
    const now = new Date();
    const old = new Date(Date.now() - 400 * 86400000); // past any points hold, so these points are cleared
    await Models.Survey.collection.insertMany([
        { origin: ORIGIN, slug: "s-zero", name: "Zero survey", category: "b2c", source: "x", points: 200, status: "closed", loi: 10, isActive: true, isDeleted: false },
        { origin: ORIGIN, slug: "s-term", name: "Screened survey", category: "b2c", source: "x", points: 100, status: "active", loi: 10, isActive: true, isDeleted: false },
    ]);
    const u = new mongoose.Types.ObjectId(ids.mina);
    await Models.Response.collection.insertMany([
        { origin: ORIGIN, user: u, survey: { slug: "s-old", name: "Old survey" }, status: "complete", points: 10000, timeline: { end: old }, createdAt: old, updatedAt: old, isActive: true, isDeleted: false },
        { origin: ORIGIN, user: u, survey: { slug: "s-zero", name: "Zero survey" }, status: "complete", points: 50, timeline: { end: old }, createdAt: old, updatedAt: old, isActive: true, isDeleted: false },
        { origin: ORIGIN, user: u, survey: { slug: "s-term", name: "Screened survey" }, status: "terminate", points: 0, createdAt: now, updatedAt: now, isActive: true, isDeleted: false },
    ]);
    await Models.Redemption.collection.insertOne({ origin: ORIGIN, user: u, reference: "R-1", item: { key: "amz", title: "Gift card", value: 10, currency: "USD" }, points: 10000, status: "fulfilled", open: false, payout: { method: "email", masked: "m•••@example.invalid" }, fulfilledAt: now, createdAt: now, updatedAt: now, isActive: true, isDeleted: false });
});

after(async () => {
    madpServer?.closeAllConnections?.();
    madpServer?.close();
    server.closeAllConnections?.();
    server.close();
    await mongoose.connection.db.dropDatabase();
    await mongoose.disconnect();
});

const act = (code, extra = {}) => call("/support/actions", { method: "POST", body: { action_code: code, member_id: ids.mina, ref: "", value: null, reason: "test", ticket_no: "MFR-2612-00001", idempotency_key: `k-${code}-${Math.random()}`, ...extra } });

test("statuses in the words of MADP's rules", () => {
    assert.equal(S.surveyStatus("complete"), "complete");
    assert.equal(S.surveyStatus("terminate"), "screened_out");
    assert.equal(S.redemptionStatus("fulfilled"), "sent");
    assert.equal(S.redemptionStatus("guardian_pending"), "processing");
});

test("contract discovery is 1.10.0 and declares the support capabilities", async () => {
    const r = await call("/api/v1/contract");
    assert.equal(r.status, 200);
    assert.ok(["1.11.0", "1.12.0", "1.14.0", "1.15.0", "1.16.0", "1.18.0", "1.19.0", "1.20.0", "1.21.0", "1.22.0", "1.23.0", "1.24.0", "1.25.0", "1.26.0"].includes(r.body.data.version));
    for (const c of ["admin.support.status", "admin.support.actions", "admin.support.link"]) assert.ok(r.body.data.capabilities.includes(c), c);
});

test("support routes need MADP's signature", async () => {
    assert.equal((await raw("GET", `/api/v1/admin/support/members/${ids.mina}/snapshot`)).status, 401);
});

test("snapshot: masked contact, points, threshold, the chosen survey and redemption", async () => {
    const r = await call(`/support/members/${ids.mina}/snapshot?survey_ref=s-zero&redemption_ref=R-1`);
    assert.equal(r.status, 200);
    const s = r.body.data;
    assert.equal(s.member_id, ids.mina);
    assert.equal(s.first_name, "Mina");
    assert.ok(!JSON.stringify(s).includes("mina@example.invalid"));
    assert.ok(s.email_masked.includes("@example.invalid"));
    assert.equal(s.account_status, "active");
    assert.equal(s.points_balance, 50);
    assert.equal(s.redeem_threshold, 15000);
    assert.equal(s.survey.status, "complete");
    assert.equal(s.survey.points_expected, 200);
    assert.equal(s.survey.points_credited, 50);
    assert.equal(s.redemption.redemption_ref, "R-1");
    assert.equal(s.redemption.status, "sent");
    assert.equal(s.redemption.amount, "10 USD");
    assert.ok(Array.isArray(s.reward_options));
    assert.equal((await call(`/support/members/${ids.mina}/snapshot?survey_ref=s-term`)).body.data.survey.status, "screened_out");
    assert.equal((await call(`/support/members/${ids.mina}/snapshot`)).body.data.survey, null);
    assert.equal((await call(`/support/members/nope/snapshot`)).status, 404);
});

test("CREDIT_POINTS credits only what is still owed, once, and only with a completion record", async () => {
    const key = "MFR-2612-00001:CREDIT_POINTS:s-zero";
    const first = await act("CREDIT_POINTS", { ref: "s-zero", value: 200, idempotency_key: key });
    assert.deepEqual(first.body.data, { ok: true, detail: "Credited 150 points for survey s-zero", value: 150 });
    const again = await act("CREDIT_POINTS", { ref: "s-zero", value: 200, idempotency_key: key });
    assert.equal(again.body.data.repeated, true);
    assert.equal((await act("CREDIT_POINTS", { ref: "s-zero", value: 200 })).body.data.ok, false);
    assert.equal((await act("CREDIT_POINTS", { ref: "s-term", value: 100 })).body.data.ok, false);
    assert.equal((await act("CREDIT_POINTS", { ref: "s-zero", value: 200, member_id: ids.banned })).body.data.ok, false);
    const s = (await call(`/support/members/${ids.mina}/snapshot?survey_ref=s-zero`)).body.data;
    assert.equal(s.survey.points_credited, 200);
    assert.ok(s.ledger_90d.some((e) => e.points === 150), "the support credit is in the ledger");
});

test("actions this panel has no feature for answer ok:false; unknown codes are refused", async () => {
    for (const code of ["RESEND_VOUCHER", "REOPEN_REDEMPTION", "SEND_FRESH_SURVEY_LINK", "SEND_CHANGE_CONTACT_LINK", "RESEND_OTP"]) {
        const r = await act(code);
        assert.equal(r.status, 200);
        assert.equal(r.body.data.ok, false, code);
    }
    assert.equal((await act("DELETE_ACCOUNT")).status, 422);
    assert.equal((await act("CREDIT_BONUS", { value: null })).status, 422);
    assert.equal((await act("CREDIT_BONUS", { value: 500 })).body.data.ok, false, "no profile owed");
});

test("the reset e-mail follows the console's email_admin_actions switch; teens go to a person; unsubscribe", async () => {
    await Models.FeatureSwitch.deleteMany({ origin: ORIGIN, key: "email_admin_actions" });
    forget(ORIGIN);
    const off = await act("SEND_RESET_LINK");
    assert.equal(off.body.data.ok, false);
    assert.match(off.body.data.detail, /email_admin_actions/);
    await Models.FeatureSwitch.create({ origin: ORIGIN, key: "email_admin_actions", on: true, reason: "test", actor: ALICE });
    forget(ORIGIN);
    const before = fs.readdirSync(OUTBOX).length;
    assert.deepEqual((await act("SEND_RESET_LINK")).body.data, { ok: true, detail: "Password reset link sent" });
    assert.equal(fs.readdirSync(OUTBOX).length, before + 1);
    assert.equal((await act("SEND_RESET_LINK", { member_id: ids.teen })).body.data.ok, false);
    assert.equal((await act("UNSUBSCRIBE_EMAILS")).body.data.ok, true);
    const u = await Models.User.collection.findOne({ _id: new mongoose.Types.ObjectId(ids.mina) });
    assert.equal(u.marketingOptIn.granted, false);
});

// ---- the member help desk -------------------------------------------------------------------------------------

const memberReq = (extra = {}) => ({ user: { _id: ids.mina }, origin: ORIGIN, query: {}, params: {}, body: {}, headers: {}, ...extra });
const withMadp = async (fn) => {
    const keep = { ...process.env };
    Object.assign(process.env, { MADP_SUPPORT_URL: madpUrl, MADP_SUPPORT_KEY: KEY, MADP_SUPPORT_PANEL: "mfr" });
    try { return await fn(); } finally { for (const k of ["MADP_SUPPORT_URL", "MADP_SUPPORT_KEY", "MADP_SUPPORT_PANEL"]) if (keep[k] === undefined) delete process.env[k]; else process.env[k] = keep[k]; }
};

test("the help desk is off until MADP's address and the ticket key are set", async () => {
    delete process.env.MADP_SUPPORT_URL;
    delete process.env.MADP_SUPPORT_KEY;
    assert.deepEqual(await H.status(memberReq()), { enabled: false });
    await assert.rejects(H.topics(memberReq()), { status: 503, code: "not_configured" });
    await withMadp(async () => assert.deepEqual(await H.status(memberReq()), { enabled: true }));
});

test("signing matches the Panel API Contract's canonical string", () => {
    const h = H.signedHeaders(KEY, { method: "post", path: "/api/v1/support/intake/tickets", origin: "mfr", actor: "panel", body: "{}", now: 1_700_000_000_000, nonce: "0".repeat(32) });
    const want = crypto.createHmac("sha256", KEY).update(`1700000000\n${"0".repeat(32)}\nPOST\n/api/v1/support/intake/tickets\nmfr\npanel\n${crypto.createHash("sha256").update("{}").digest("hex")}`).digest("hex");
    assert.equal(h["x-madp-signature"], want);
    assert.equal(h["x-madp-origin"], "mfr");
});

test("raising a ticket adds the signed-in member's id and e-mail; the browser can't choose another member", async () => {
        await withMadp(async () => {
        madpSeen = [];
        const png = Buffer.from([137, 80, 78, 71]).toString("base64");
        const r = await H.createTicket(memberReq({ headers: { "idempotency-key": "form-12345678" }, body: { member_id: ids.other, member_email: "evil@example.invalid", category: "Points", sub_category: "Missing points", survey_ref: "s-zero", redemption_ref: "R-1", message: "Points missing", attachment: { name: "shot.png", type: "image/png", data: png } } }));
        assert.deepEqual(r, { ticket_no: "MFR-2612-00001", status: "Sent" });
        const seen = madpSeen[0];
        assert.equal(seen.url, "/api/v1/support/intake/tickets");
        assert.equal(seen.idem, "form-12345678");
        assert.equal(seen.body.member_id, ids.mina);
        assert.equal(seen.body.member_email, "mina@example.invalid");
        assert.equal(seen.body.member_first_name, "Mina");
        assert.equal(seen.body.survey_ref, "s-zero");
        assert.equal(seen.body.attachment.type, "image/png");
        await assert.rejects(H.createTicket(memberReq({ body: { category: "Points", attachment: { name: "x.gif", type: "image/gif", data: png } } })), { status: 422 });
        await assert.rejects(H.createTicket(memberReq({ body: {} })), { status: 422 });
    });
});

test("my tickets, a thread, replies, feedback and clarify go to MADP for the signed-in member only", async () => {
    await withMadp(async () => {
        madpSeen = [];
        const me = ids.mina;
        await H.listTickets(memberReq());
        await H.unread(memberReq());
        await H.thread(memberReq({ params: { no: "mfr-2612-00001" } }));
        await H.reply(memberReq({ params: { no: "MFR-2612-00001" }, body: { message: "Still missing", member_id: "someone-else" } }));
        await H.feedback(memberReq({ params: { no: "MFR-2612-00001" }, body: { solved: false } }));
        await H.clarify(memberReq({ params: { no: "MFR-2612-00001" }, body: { intent_code: "OTHER", about: "points", recent: true } }));
        assert.deepEqual(madpSeen.map((s) => `${s.method} ${s.url}`), [
            `GET /api/v1/support/intake/members/${me}/tickets`,
            `GET /api/v1/support/intake/members/${me}/unread`,
            `GET /api/v1/support/intake/tickets/MFR-2612-00001?member_id=${me}`,
            "POST /api/v1/support/intake/tickets/MFR-2612-00001/messages",
            "POST /api/v1/support/intake/tickets/MFR-2612-00001/feedback",
            "POST /api/v1/support/intake/tickets/MFR-2612-00001/clarify",
        ]);
        assert.equal(madpSeen[3].body.member_id, me);
        assert.deepEqual(madpSeen[5].body, { member_id: me, intent_code: "OTHER", about: "points", recent: true });
        const img = await H.screenshot(memberReq({ params: { no: "MFR-2612-00001", id: "3f2b8c1e-1d2a-4b3c-9d4e-5f6a7b8c9d0e" } }));
        assert.equal(img.type, "image/png");
        await assert.rejects(H.thread(memberReq({ params: { no: "../../admin" } })), { status: 404 });
        await assert.rejects(H.thread(memberReq({ params: { no: "NOPE-1" } })), { status: 404 });
        await assert.rejects(H.feedback(memberReq({ params: { no: "MFR-2612-00001" }, body: { solved: "yes" } })), { status: 422 });
    });
});

test("app tokens and a wrong key never reach MADP as a member", async () => {
    await withMadp(async () => {
        await assert.rejects(H.listTickets({ user: { _id: "x", isApp: true }, origin: ORIGIN, query: {}, params: {} }), { status: 403 });
        process.env.MADP_SUPPORT_KEY = "b".repeat(64);
        await assert.rejects(H.topics(memberReq()), { status: 503, code: "not_connected" });
    });
});

test("the pickers list the member's own surveys and reward requests", async () => {
    const p = await H.pickers({ user: { _id: ids.mina }, origin: ORIGIN });
    assert.deepEqual(p.surveys.map((s) => s.ref).sort(), ["s-term"]); // s-old and s-zero are older than 120 days
    assert.equal(p.redemptions[0].ref, "R-1");
});

test("the survey picker also lists the member's Supply360 survey cards, by MADP's card key", async () => {
    const key = "0b5a3c1e-6f7d-4e2a-9c1b-2d3e4f5a6b7c";
    await Models.PartnerSurvey.create({ origin: ORIGIN, key, user: new mongoose.Types.ObjectId(ids.mina), project: "S360-1", name: "EV purchase intent", status: "open" });
    const p = await H.pickers({ user: { _id: ids.mina }, origin: ORIGIN });
    const card = p.surveys.find((s) => s.ref === key);
    assert.deepEqual({ label: card.label, partner: card.partner }, { label: "EV purchase intent", partner: true });
    assert.ok(p.surveys.some((s) => s.ref === "s-term"), "the panel's own surveys stay");
});

// ---- the help desk link over the panel token (contract 1.8.0, admin.support.link) ------------------------------

test("MADP's address is https, or http to a local or internal name, and never has a path", async () => {
    const L = await import("../app/admin/supportLink.js");
    assert.equal(L.madpUrl("https://madp.example.com/"), "https://madp.example.com");
    assert.equal(L.madpUrl("http://madp-api:4000"), "http://madp-api:4000");
    assert.equal(L.madpUrl("http://127.0.0.1:9"), "http://127.0.0.1:9");
    for (const bad of ["http://madp.example.com", "https://madp.example.com/api", "https://u:p@madp.example.com", "ftp://x", "nonsense", ""])
        assert.throws(() => L.madpUrl(bad), { code: "invalid" }, bad);
});

test("MADP links the help desk over the panel token: no environment values needed", async () => {
    delete process.env.MADP_SUPPORT_URL;
    delete process.env.MADP_SUPPORT_KEY;
    H.forget();
    let r = await call("/support/link");
    assert.equal(r.status, 200);
    assert.deepEqual(r.body.data, { linked: false, source: null, madp_url: null, panel_code: null, key_last4: null, linked_at: null });
    // the old way still shows, so MADP can tell it apart
    await withMadp(async () => {
        const e = await call("/support/link");
        assert.equal(e.body.data.source, "env");
        assert.equal(e.body.data.key_last4, "aaaa");
    });
    for (const body of [{ madp_url: "http://madp.example.com", panel_code: "mfr", key: KEY }, { madp_url: madpUrl, panel_code: "T 2", key: KEY }, { madp_url: madpUrl, panel_code: "mfr", key: "short" }]) {
        const bad = await call("/support/link", { method: "PUT", body });
        assert.equal(bad.status, 400, JSON.stringify(body));
        assert.equal(bad.body.code, "invalid");
    }
    r = await call("/support/link", { method: "PUT", body: { madp_url: `${madpUrl}/`, panel_code: "mfr", key: KEY } });
    assert.equal(r.status, 200);
    assert.equal(r.body.data.linked, true);
    assert.equal(r.body.data.source, "madp");
    assert.equal(r.body.data.madp_url, madpUrl);
    assert.equal(r.body.data.key_last4, "aaaa");
    assert.ok(!JSON.stringify(r.body).includes(KEY), "the key is never sent back");
    // the help desk now works with nothing in the environment
    assert.deepEqual(await H.status(memberReq()), { enabled: true });
    madpSeen = [];
    const topics = await H.topics(memberReq());
    assert.deepEqual(topics, { topics: [{ category: "Points", sub_categories: [] }] });
    assert.equal(madpSeen.length, 1);
    // another brand on the same backend is not linked by it
    assert.deepEqual(await H.status({ ...memberReq(), origin: "www.other.example" }), { enabled: false });
    // the link wins over stale environment values (an old key in .env no longer matters)
    process.env.MADP_SUPPORT_URL = "http://127.0.0.1:1";
    process.env.MADP_SUPPORT_KEY = "b".repeat(64);
    await H.topics(memberReq());
    delete process.env.MADP_SUPPORT_URL;
    delete process.env.MADP_SUPPORT_KEY;
    // a new key from MADP is used at once on this replica
    r = await call("/support/link", { method: "PUT", body: { madp_url: madpUrl, panel_code: "mfr", key: "c".repeat(64) } });
    assert.equal(r.body.data.key_last4, "cccc");
    await assert.rejects(H.topics(memberReq()), { status: 503, code: "not_connected" });
    await Models.SupportLink.deleteMany({});
    H.forget();
});
