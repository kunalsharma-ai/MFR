// SampMail OTP pilot (app/utils/sampmail.js): off unless configured, only for listed origins, falls back to the
// usual email service on any failure, never falls back for suppressed addresses. No database needed.
import { test } from "node:test";
import assert from "node:assert/strict";
import mailOk from "../app/utils/mailOk.js";
import { sendOtpMail, sampmailFor } from "../app/utils/sampmail.js";

const ENV = { SAMPMAIL_API_URL: "https://core.example.com/", SAMPMAIL_API_KEY: "smk_test", SAMPMAIL_ORIGINS: "https://myfrequentrewards.com, https://other.example" };
const H = { origin: "https://myfrequentrewards.com", "content-type": "application/json" };
const HTML = "<p>Your code is <b>482913</b></p>";
const quiet = { error() {} };

function harness(reply) {
    const calls = { fetch: [], fallback: 0 };
    const fetchImpl = async (url, init) => { calls.fetch.push({ url, init, body: JSON.parse(init.body) }); return typeof reply === "function" ? reply() : reply; };
    const fallback = async () => { calls.fallback++; return { status: 200, data: { ok: true } }; };
    return { calls, opts: { env: ENV, fetchImpl, fallback, log: quiet } };
}
const json = (status, body) => ({ status, json: async () => body });

test("off when not configured or origin not listed", async () => {
    assert.equal(sampmailFor(H.origin, {}), null);
    assert.equal(sampmailFor(H.origin, { ...ENV, SAMPMAIL_API_KEY: "" }), null);
    assert.equal(sampmailFor("https://unlisted.example", ENV), null);
    assert.deepEqual(sampmailFor("https://MyFrequentRewards.com/", ENV), { url: "https://core.example.com", key: "smk_test" });
    const h = harness(json(202, { id: "x", status: "queued" }));
    const r = await sendOtpMail({ ...H, origin: "https://unlisted.example" }, "a@b.co", "S", HTML, h.opts);
    assert.equal(h.calls.fetch.length, 0); assert.equal(h.calls.fallback, 1); assert.ok(mailOk(r));
});

test("sends through SampMail with content, key and a stable idempotency key", async () => {
    const h = harness(json(202, { id: "m1", status: "queued", duplicate: false }));
    const r = await sendOtpMail(H, "a@b.co", "My Frequent Rewards: Registration", HTML, h.opts);
    assert.equal(h.calls.fallback, 0);
    const c = h.calls.fetch[0];
    assert.equal(c.url, "https://core.example.com/v1/send");
    assert.equal(c.init.headers.authorization, "Bearer smk_test");
    assert.deepEqual(c.body.content, { subject: "My Frequent Rewards: Registration", html: HTML });
    assert.equal(c.body.to, "a@b.co"); assert.equal(c.body.expires_in, 3600);
    assert.ok(mailOk(r)); assert.equal(r.data.via, "sampmail");
    await sendOtpMail(H, "a@b.co", "My Frequent Rewards: Registration", HTML, h.opts);
    assert.equal(h.calls.fetch[1].body.idempotency_key, c.body.idempotency_key, "same email, same key");
    await sendOtpMail(H, "a@b.co", "My Frequent Rewards: Registration", HTML.replace("482913", "111222"), h.opts);
    assert.notEqual(h.calls.fetch[2].body.idempotency_key, c.body.idempotency_key, "new code, new key");
});

test("falls back to the email service when SampMail refuses or can't be reached", async () => {
    for (const reply of [json(503, { message: "down" }), json(429, { message: "limit" }), json(403, { message: "paused" }), () => { throw Object.assign(new Error("connect ECONNREFUSED"), { code: "ECONNREFUSED" }); }]) {
        const h = harness(reply);
        const r = await sendOtpMail(H, "a@b.co", "S", HTML, h.opts);
        assert.equal(h.calls.fallback, 1); assert.ok(mailOk(r));
    }
});

test("suppressed address: not sent, no fallback", async () => {
    const h = harness(json(202, { id: "m2", status: "suppressed" }));
    const r = await sendOtpMail(H, "gone@b.co", "S", HTML, h.opts);
    assert.equal(h.calls.fallback, 0); assert.equal(mailOk(r), false);
});

test("an unbuilt template never reaches SampMail", async () => {
    const h = harness(json(202, { id: "m3", status: "queued" }));
    await sendOtpMail(H, "a@b.co", "S", { error: "template failed" }, h.opts);
    assert.equal(h.calls.fetch.length, 0); assert.equal(h.calls.fallback, 1);
});
