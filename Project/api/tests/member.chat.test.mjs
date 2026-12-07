// Member chat with the team (Messages page, Dec 2026): the member side (/api/v1/chat) and MADP's side
// (/api/v1/admin/chat, capability admin.chat, signed), the change feeds, and the reply e-mail behind email_chat_reply.
//
//   MONGO_URL=mongodb://127.0.0.1:27017/mfr_member_chat node --test --test-force-exit tests/member.chat.test.mjs
import test from "node:test";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
import dns from "node:dns";

dns.resolveMx = (domain, cb) => cb(null, [{ exchange: `mx.${domain}`, priority: 10 }]);
process.env.JWT_SECRET = process.env.JWT_SECRET || "test-secret";
const OUTBOX = fs.mkdtempSync(path.join(os.tmpdir(), "chat-outbox-"));
process.env.ENGAGEMENT_MAIL_OUTBOX = OUTBOX;
const SECRET = "test-admin-secret-0123456789abcdef";
const MHO = "www.myhealthopinions.com";
process.env.MADP_ADMIN_API_SECRETS = SECRET;

const { default: mongoose } = await import("mongoose");
const { default: express } = await import("express");
const { default: cookieParser } = await import("cookie-parser");
const { default: appRoute } = await import("../app/routes/index.js");
const { setOrigin } = await import("../app/utils/index.js");
const { generate } = await import("../app/utils/token.js");
const { sign } = await import("../app/admin/auth.js");
const { CAPABILITIES } = await import("../app/admin/contract.js");
const S = await import("../app/engagement/switches.js");

await mongoose.connect(process.env.MONGO_URL || `mongodb://127.0.0.1:27017/mfr_member_chat_${Date.now()}`);
await mongoose.connection.db.dropDatabase();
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
let ip = 1;

async function admin(method, p, body, { origin = MFR } = {}) {
    const raw = body ? JSON.stringify(body) : "";
    const ts = String(Math.floor(Date.now() / 1000));
    const nonce = crypto.randomBytes(16).toString("hex");
    const res = await fetch(`${BASE}${p}`, { method, body: raw || undefined, headers: { "content-type": "application/json", "x-madp-timestamp": ts, "x-madp-origin": origin, "x-madp-actor": ALICE, "x-madp-nonce": nonce, "x-madp-signature": sign(SECRET, { nonce, timestamp: ts, method, path: p, origin, actor: ALICE, body: raw }) } });
    return { status: res.status, json: await res.json().catch(() => ({})) };
}
async function asMember(id, method, p, body, extra = {}) {
    const res = await fetch(`${BASE}${p}`, { method, body: body ? JSON.stringify(body) : undefined, headers: { "content-type": "application/json", "x-real-ip": `10.9.0.${ip++ % 250}`, authorization: `Bearer ${generate({ _id: id, origin: MFR, ...extra })}` } });
    return { status: res.status, json: await res.json().catch(() => ({})) };
}
const db = mongoose.connection.db;
const base = (origin) => ({ origin, isActive: true, isDeleted: false, createdAt: new Date(), updatedAt: new Date() });
async function member(origin, first, extra = {}) {
    const { insertedId } = await db.collection("User").insertOne({
        ...base(origin), name: { first, last: "Demo" }, mail: `${first.toLowerCase()}@example.invalid`, dob: new Date("1990-05-01"),
        category: "b2c", isVerified: { email: "verified" }, address: [{ country: "india" }], memberStatus: "active", ...extra,
    });
    return String(insertedId);
}
const asha = await member(MFR, "Asha");
const ben = await member(MFR, "Ben", { category: "b2b" });
const tia = await member(MFR, "Tia", { category: "b2c-minor", dob: new Date("2011-03-01") });
const mo = await member(MHO, "Mo");
const mails = () => fs.readdirSync(OUTBOX).filter((f) => f.includes("chat-reply"));
const settle = () => new Promise((r) => setTimeout(r, 5200)); // the change feeds leave out the last 5 seconds

test.after(async () => { server.close(); await mongoose.disconnect(); });

test("the member has an empty conversation until they write, then the team sees it", async () => {
    const empty = await asMember(asha, "GET", "/api/v1/chat");
    assert.equal(empty.status, 200, JSON.stringify(empty.json));
    assert.equal(empty.json.data.thread, null);
    assert.deepEqual(empty.json.data.items, []);
    assert.ok(empty.json.data.topics.includes("points"));

    const bad = await asMember(asha, "POST", "/api/v1/chat/messages", { text: "   " });
    assert.equal(bad.status, 400);
    const long = await asMember(asha, "POST", "/api/v1/chat/messages", { text: "x".repeat(2001) });
    assert.equal(long.status, 400);

    const sent = await asMember(asha, "POST", "/api/v1/chat/messages", { text: "<b>Hi</b> my points for the grocery survey are missing", topic: "points", clientId: "c-asha-1" });
    assert.equal(sent.status, 200, JSON.stringify(sent.json));
    assert.equal(sent.json.data.message.text, "Hi my points for the grocery survey are missing", "tags are stripped");
    assert.equal(sent.json.data.thread.status, "open");
    // a retried send with the same clientId lands once
    const again = await asMember(asha, "POST", "/api/v1/chat/messages", { text: "<b>Hi</b> my points for the grocery survey are missing", clientId: "c-asha-1" });
    assert.equal(again.json.data.message.id, sent.json.data.message.id);
    await asMember(asha, "POST", "/api/v1/chat/messages", { text: "It was yesterday evening" });

    const l = await admin("GET", `${V1}/chat/threads`);
    assert.equal(l.status, 200, JSON.stringify(l.json));
    assert.equal(l.json.data.total, 1);
    const row = l.json.data.items[0];
    assert.deepEqual([row.status, row.topic, row.segment, row.unread, row.messages, row.last.from], ["open", "points", "consumer", 2, 2, "member"]);
    assert.equal(row.member.email, "a***@example.invalid", "e-mail masked by default");
    assert.equal((await admin("GET", `${V1}/chat/threads?full=1`)).json.data.items[0].member.email, "asha@example.invalid");
    assert.equal(l.json.data.summary.open, 1);
    assert.equal(l.json.data.summary.unread, 1);
    // another brand sees nothing of it
    assert.equal((await admin("GET", `${V1}/chat/threads`, null, { origin: MHO })).json.data.total, 0);
    assert.equal((await admin("GET", `${V1}/chat/threads/${row.id}`, null, { origin: MHO })).status, 404);
});

test("the team reads and answers from MADP; the member sees the reply, unread count and read ticks", async () => {
    const id = (await admin("GET", `${V1}/chat/threads`)).json.data.items[0].id;
    const d = await admin("GET", `${V1}/chat/threads/${id}`);
    assert.deepEqual(d.json.data.conversation.map((m) => m.from), ["member", "member"]);
    assert.equal(d.json.data.unread, 2, "opening does not mark read by itself");
    const r = await admin("POST", `${V1}/chat/threads/${id}/read`);
    assert.equal(r.json.data.unread, 0);

    const rep = await admin("POST", `${V1}/chat/threads/${id}/reply`, { message: "Thanks Asha, we asked the client to confirm. You will have them within 48 hours.", agentName: "Ravi", clientId: "madp-r-1" });
    assert.equal(rep.status, 200, JSON.stringify(rep.json));
    assert.deepEqual([rep.json.data.status, rep.json.data.emailSent, rep.json.data.emailReason], ["waiting", false, "switch_off"]);
    const dup = await admin("POST", `${V1}/chat/threads/${id}/reply`, { message: "Thanks Asha, we asked the client to confirm. You will have them within 48 hours.", agentName: "Ravi", clientId: "madp-r-1" });
    assert.equal(dup.json.data.duplicate, true);
    assert.equal(dup.json.data.message.id, rep.json.data.message.id);
    assert.equal(mails().length, 0, "no e-mail while the switch is off");

    assert.equal((await asMember(asha, "GET", "/api/v1/chat/unread")).json.data.n, 1);
    const mine = await asMember(asha, "GET", "/api/v1/chat");
    const last = mine.json.data.items.at(-1);
    assert.deepEqual([last.from, last.agent], ["team", "Ravi"]);
    assert.ok(mine.json.data.items[0].readAt, "the member's messages show as read by the team");
    assert.equal(mine.json.data.thread.status, "waiting");
    await asMember(asha, "POST", "/api/v1/chat/read");
    assert.equal((await asMember(asha, "GET", "/api/v1/chat/unread")).json.data.n, 0);
    const seen = await admin("GET", `${V1}/chat/threads/${id}`);
    assert.ok(seen.json.data.conversation.at(-1).readAt, "the team sees the member read the reply");

    // close, then the member writing again opens it
    assert.equal((await admin("POST", `${V1}/chat/threads/${id}/status`, { status: "closed" })).json.data.after.status, "closed");
    assert.equal((await admin("POST", `${V1}/chat/threads/${id}/status`, { status: "gone" })).status, 400);
    assert.equal((await admin("GET", `${V1}/chat/threads`)).json.data.total, 0, "closed ones are not in the default list");
    assert.equal((await admin("GET", `${V1}/chat/threads?status=closed`)).json.data.total, 1);
    await asMember(asha, "POST", "/api/v1/chat/messages", { text: "Got them, thank you!" });
    assert.equal((await admin("GET", `${V1}/chat/threads/${id}`)).json.data.status, "open");
    const up = await admin("PUT", `${V1}/chat/threads/${id}`, { assignedTo: "Ravi@Example.invalid" });
    assert.equal(up.json.data.assignedTo, "ravi@example.invalid");
    assert.equal((await admin("GET", `${V1}/chat/threads?assignedTo=ravi@example.invalid`)).json.data.total, 1);
    assert.equal((await admin("PUT", `${V1}/chat/threads/${id}`, { topic: "spaceships" })).status, 400);
});

test("the team can start a conversation; members only ever see their own", async () => {
    const s = await admin("POST", `${V1}/chat/threads`, { memberId: ben, message: "Hello Ben, a quick question about your company size answer.", agentName: "Neha" });
    assert.equal(s.status, 200, JSON.stringify(s.json));
    assert.equal((await admin("POST", `${V1}/chat/threads`, { memberId: mo, message: "Wrong brand" })).status, 404);
    const benSees = await asMember(ben, "GET", "/api/v1/chat");
    assert.equal(benSees.json.data.items.length, 1);
    assert.equal(benSees.json.data.items[0].agent, "Neha");
    assert.ok(!JSON.stringify(benSees.json).includes("grocery"), "Ben never sees Asha's messages");
    const fm = await admin("GET", `${V1}/chat/members/${ben}`);
    assert.equal(fm.json.data.thread.segment, "professional");
    assert.equal((await admin("GET", `${V1}/chat/members/${tia}`)).json.data.thread, null);
});

test("an admin 'log in as member' session can read but not write or mark read", async () => {
    const { insertedId } = await db.collection("AdminSession").insertOne({ ...base(MFR), hash: "h-chat-test", user: new mongoose.Types.ObjectId(asha), actor: ALICE, reason: "test", redeemBy: new Date(Date.now() + 6e4), expiresAt: new Date(Date.now() + 6e5), usedAt: new Date() });
    const adm = { adm: { sid: String(insertedId), by: ALICE } };
    const w = await asMember(asha, "POST", "/api/v1/chat/messages", { text: "written by an admin" }, adm);
    assert.equal(w.status, 403, JSON.stringify(w.json));
    assert.equal((await asMember(asha, "POST", "/api/v1/chat/read", null, adm)).status, 403);
});

test("reply e-mail: only with email_chat_reply on, never to teens, once per 6 hours", async () => {
    const sw = await admin("PUT", `${V1}/switches/email_chat_reply`, { on: true, reason: "turn on chat reply e-mail for the test" });
    assert.equal(sw.status, 200, JSON.stringify(sw.json));
    S.forget();
    await asMember(tia, "POST", "/api/v1/chat/messages", { text: "How do I level up?" });
    const tid = (await admin("GET", `${V1}/chat/threads?segment=teen`)).json.data.items[0].id;
    const tr = await admin("POST", `${V1}/chat/threads/${tid}/reply`, { message: "Finish your basic profiles first!" });
    assert.deepEqual([tr.json.data.emailSent, tr.json.data.emailReason], [false, "teen"]);

    const aid = (await admin("GET", `${V1}/chat/members/${asha}`)).json.data.thread.id;
    const a1 = await admin("POST", `${V1}/chat/threads/${aid}/reply`, { message: "Glad it worked out!" });
    assert.equal(a1.json.data.emailSent, true, JSON.stringify(a1.json));
    const a2 = await admin("POST", `${V1}/chat/threads/${aid}/reply`, { message: "Anything else?" });
    assert.deepEqual([a2.json.data.emailSent, a2.json.data.emailReason], [false, "recently_emailed"]);
    const files = mails();
    assert.equal(files.length, 1);
    const m = JSON.parse(fs.readFileSync(path.join(OUTBOX, files[0]), "utf8"));
    assert.equal(m.to, "asha@example.invalid");
    assert.equal(m.data.reply.text, "Glad it worked out!");
    await admin("PUT", `${V1}/switches/email_chat_reply`, { on: false, reason: "back off after the test" });
    S.forget();
});

test("change feeds: signed admin feed and the app-token /changes/chat feed page by cursor", async () => {
    await settle();
    const f1 = await admin("GET", `${V1}/chat/changes?limit=3`);
    assert.equal(f1.status, 200, JSON.stringify(f1.json));
    assert.equal(f1.json.data.items.length, 3);
    assert.equal(f1.json.data.more, true);
    let all = [...f1.json.data.items];
    let cursor = f1.json.data.cursor;
    for (let i = 0; i < 20 && cursor; i++) {
        const n = await admin("GET", `${V1}/chat/changes?limit=3&cursor=${encodeURIComponent(cursor)}`);
        all = all.concat(n.json.data.items);
        cursor = n.json.data.cursor;
        if (!n.json.data.more) break;
    }
    assert.equal(new Set(all.map((x) => x.id)).size, all.length, "no message twice");
    assert.ok(all.some((x) => x.from === "team" && x.agent === "Ravi"));
    const th = await admin("GET", `${V1}/chat/changes?kind=threads`);
    assert.equal(th.json.data.items.length, 3);
    assert.equal((await admin("GET", `${V1}/chat/changes?kind=nope`)).status, 400);
    assert.equal((await admin("GET", `${V1}/chat/changes`, null, { origin: MHO })).json.data.items.length, 0);

    // members can't read the feed
    assert.equal([401, 403].includes((await asMember(asha, "GET", "/api/v1/changes/chat")).status), true);
});

test("discovery lists admin.chat; summary counts", async () => {
    assert.ok(CAPABILITIES.includes("admin.chat"));
    const s = await admin("GET", `${V1}/chat/summary`);
    assert.equal(s.status, 200);
    assert.equal(typeof s.json.data.unread, "number");
    assert.equal(s.json.data.lateHours, 24);
});
