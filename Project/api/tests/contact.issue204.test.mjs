// Issue #204: the website's Live Help form and Contact page posted to endpoints that did not exist; they now create
// a support ticket through the public /api/v1/contact routes.
//   node --test --test-force-exit tests/contact.issue204.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { start, mongoose } from "./helpers/harness.mjs";

const H = await start("mfr_contact204");
test.after(() => H.stop());
const db = mongoose.connection.db;
await db.collection("idconfig").insertOne({ origin: H.ORIGIN, isActive: true, isDeleted: false, module: "support-ticket", limit: 100000, prefix: "MFR-", suffix: "", sequence: 1, minLength: 4 });

test("#204 Live Help sends the question to the support team as a ticket, signed out", async () => {
    const r = await H.call("POST", "/api/v1/contact/lead", { name: "Ravi K", email: "Ravi@Example.com", phone: "+91 98765 43210", country: "India", consent: true, website: "", question: "How do I redeem <b>points</b>?", page: "/rewards" }, null);
    assert.equal(r.status, 200, r.text);
    assert.equal(r.json.status, "success", r.text);
    assert.ok(r.json.data.ticketNo, r.text);
    const t = await db.collection("SupportTicket").findOne({ ticketNo: r.json.data.ticketNo });
    assert.equal(t.issueRaisedBy.email, "ravi@example.com");
    assert.equal(t.department, "website");
    assert.ok(t.description.includes("&lt;b&gt;points&lt;/b&gt;"), "the visitor's text is escaped");
    assert.ok(t.description.includes("+91 98765 43210"));
});

test("#204 bad input is refused; a filled honeypot stores nothing", async () => {
    const bad = await H.call("POST", "/api/v1/contact/lead", { name: "A", email: "nope", consent: true, question: "Hi" }, null);
    assert.equal(bad.status, 400);
    const noConsent = await H.call("POST", "/api/v1/contact/lead", { name: "A", email: "a@example.com", question: "Hi" }, null);
    assert.equal(noConsent.status, 400);
    const before = await db.collection("SupportTicket").countDocuments();
    const bot = await H.call("POST", "/api/v1/contact/lead", { name: "Bot", email: "b@example.com", consent: true, question: "spam", website: "http://x" }, null);
    assert.equal(bot.json.status, "success");
    assert.equal(await db.collection("SupportTicket").countDocuments(), before);
});

test("#204 the Contact page form works too", async () => {
    const r = await H.call("PUT", "/api/v1/contact", { name: "Meera", email: "meera@example.com", topic: "rewards", message: "Where is my gift card?" }, null);
    assert.equal(r.json.status, "success", r.text);
    const t = await db.collection("SupportTicket").findOne({ ticketNo: r.json.data.ticketNo });
    assert.equal(t.category, "rewards");
});
