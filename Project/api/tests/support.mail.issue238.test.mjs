// Issue #238: no e-mail when a member raised a ticket. Help desk tickets (sent to MADP) mailed nobody, and the panel's
// own tickets failed silently. Both now send the member the "ticket received" mail (member/ticketMail.js).
//   node --test --test-force-exit tests/support.mail.issue238.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import crypto from "node:crypto";

// fake template + email services; every mail sent is kept in `sent`
const sent = [];
let emailDown = false;
const listen = (fn) => new Promise((r) => {
    const s = http.createServer((req, res) => { let b = ""; req.on("data", (c) => (b += c)); req.on("end", () => fn(req, res, b ? JSON.parse(b) : {})); });
    s.listen(0, "127.0.0.1", () => r(s));
});
const json = (res, status, body) => { res.writeHead(status, { "content-type": "application/json" }); res.end(JSON.stringify(body)); };
const tpl = await listen((req, res, b) => { res.writeHead(200, { "content-type": "text/html" }); res.end(`<p>${req.url} ${b?.data?.ticketNo || ""} ${b?.data?.subject || ""}</p>`); });
const mail = await listen((req, res, b) => { if (emailDown) return json(res, 405, { headers: {} }); sent.push(b); json(res, 200, { status: "success" }); });
process.env.EMAIL_TEMPLATE_URL = `http://127.0.0.1:${tpl.address().port}`;
process.env.EMAIL_SERVICE_URL = `http://127.0.0.1:${mail.address().port}`;
process.env.SUPPORT_TEAM_EMAILS = "support@example.com, not-an-address";

// fake MADP intake
const KEY = "c".repeat(64);
let madpAnswer = { ticket_no: "MFR-2612-00042", status: "Sent" };
const madp = await listen((req, res) => {
    if (req.method === "POST" && req.url === "/api/v1/support/intake/tickets") return json(res, 201, madpAnswer);
    return json(res, 200, { ok: true });
});

const { start, Models, mongoose } = await import("./helpers/harness.mjs");
const H = await start("mfr_issue238");
const T = await import("../app/member/ticketMail.js");
const db = mongoose.connection.db;
await db.collection("idconfig").insertOne({ origin: H.ORIGIN, isActive: true, isDeleted: false, module: "support-ticket", limit: 100000, prefix: "MFR-", suffix: "", sequence: 1, minLength: 4 });
test.after(async () => { for (const s of [tpl, mail, madp]) { s.closeAllConnections?.(); s.close(); } await H.stop(); });

const SEGMENTS = [["Consumer", "b2c"], ["Professional", "b2b"], ["Teen", "b2c-minor"]];
const agent = await H.member({ first: "Asha", role: "agent" });

for (const [label, category] of SEGMENTS) {
    test(`#238 ${label}: a ticket on the panel's support API mails the member and the team`, async () => {
        sent.length = 0;
        const m = await H.member({ first: label, category, dob: category === "b2c-minor" ? new Date("2011-01-01") : undefined });
        const r = await H.call("PUT", "/api/v1/support", { subject: "Points missing", description: "<p>Help</p>", category: "points" }, m.token);
        assert.equal(r.json.status, "success", r.text);
        const no = r.json.data.ticketNo;
        assert.ok(no);
        const toMember = sent.filter((x) => x.to === m.user.mail);
        assert.equal(toMember.length, 1, "one received mail to the member");
        assert.match(toMember[0].content, /ticket-created-user/);
        assert.ok(toMember[0].content.includes(no), "the mail names the ticket number");
        const team = sent.filter((x) => x.to !== m.user.mail).map((x) => x.to).sort();
        assert.deepEqual(team, [agent.user.mail, "support@example.com"].sort(), "agents plus SUPPORT_TEAM_EMAILS (bad ones dropped)");
    });

    test(`#238 ${label}: a help desk ticket (MADP) mails the member once`, async () => {
        sent.length = 0;
        T._resetMailed();
        const m = await H.member({ first: label, category, dob: category === "b2c-minor" ? new Date("2011-01-01") : undefined });
        const keep = { ...process.env };
        Object.assign(process.env, { MADP_SUPPORT_URL: `http://127.0.0.1:${madp.address().port}`, MADP_SUPPORT_KEY: KEY, MADP_SUPPORT_PANEL: "mfr" });
        try {
            madpAnswer = { ticket_no: `MFR-2612-${crypto.randomInt(10000, 99999)}`, status: "Sent" };
            const body = { category: "Points", sub_category: "Missing points", message: "Where are my points?" };
            const r = await H.call("POST", "/api/v1/helpdesk/tickets", body, m.token);
            assert.equal(r.json.status, "success", r.text);
            assert.equal(r.json.data.ticket_no, madpAnswer.ticket_no);
            assert.equal(sent.length, 1, "member only: the team hears through MADP");
            assert.equal(sent[0].to, m.user.mail);
            assert.ok(sent[0].content.includes(madpAnswer.ticket_no));
            assert.ok(sent[0].content.includes("Points: Missing points"));
            // a retried request gets the same ticket number: no second mail
            await H.call("POST", "/api/v1/helpdesk/tickets", body, m.token);
            assert.equal(sent.length, 1);
            // a message MADP joined to an open ticket: no new mail
            madpAnswer = { ticket_no: "MFR-2612-77777", status: "Sent", merged: true };
            await H.call("POST", "/api/v1/helpdesk/tickets", body, m.token);
            assert.equal(sent.length, 1);
        } finally {
            for (const k of ["MADP_SUPPORT_URL", "MADP_SUPPORT_KEY", "MADP_SUPPORT_PANEL"]) if (keep[k] === undefined) delete process.env[k]; else process.env[k] = keep[k];
        }
    });
}

test("#238 a mail service failure is reported, never fails the ticket", async () => {
    emailDown = true;
    try {
        const m = await H.member({ first: "Down" });
        const r = await H.call("PUT", "/api/v1/support", { subject: "Hi", description: "x" }, m.token);
        assert.equal(r.json.status, "success", r.text);
        const out = await T.ticketCreated(H.ORIGIN, { user: { name: "Down", email: m.user.mail }, data: { ticketNo: "X-1", subject: "s" } });
        assert.deepEqual(out, { member: false, team: 0 });
    } finally {
        emailDown = false;
    }
});

test("#238 the website contact form still mails the team only", async () => {
    sent.length = 0;
    const r = await H.call("PUT", "/api/v1/contact", { name: "Meera", email: "meera@example.com", topic: "rewards", message: "Where is my gift card?" }, null);
    assert.equal(r.json.status, "success", r.text);
    assert.ok(sent.length >= 1);
    assert.ok(!sent.some((x) => x.to === "meera@example.com"), "never mails the address a visitor typed");
});
