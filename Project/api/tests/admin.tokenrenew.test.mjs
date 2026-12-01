// The token MADP calls with: its lifetime and renewing it from MADP (contract 1.5.0, admin.token, utils/appToken.js).
//   node --test --test-force-exit tests/admin.tokenrenew.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import jwt from "jsonwebtoken";
import { start, Models } from "./helpers/harness.mjs";

delete process.env.MADP_ADMIN_API_SECRETS;
delete process.env.MADP_ADMIN_API_ORIGINS;
const H = await start("mfr_admin_token_renew");
test.after(() => H.stop());

const DAY = 86400000;
const renew = (token, body) => H.call("POST", "/api/v1/admin/token/renew", body, token);
const info = (token) => H.call("GET", "/api/v1/admin/token", null, token);

test("only an admin or app token may read or renew", async () => {
    const m = await H.member();
    assert.equal((await info(m.token)).status, 403);
    assert.equal((await renew(m.token, { lifetimeDays: 30 })).status, 403);
});

test("a bad lifetime is refused", async () => {
    const admin = await H.member({ role: "root" });
    for (const lifetimeDays of [0, 3651, 1.5, "30", undefined]) {
        const r = await renew(admin.token, { lifetimeDays });
        assert.equal(r.status, 400, String(lifetimeDays));
        assert.equal(r.json.code, "invalid");
    }
    assert.equal((await renew(admin.token, { lifetimeDays: 30, previousEndsInMinutes: 5000 })).status, 400);
});

test("an admin's sign-in token renews into a MADP app token with the chosen lifetime", async () => {
    const admin = await H.member({ role: "root" });
    const before = await info(admin.token);
    assert.equal(before.status, 200, before.text);
    assert.equal(before.json.data.kind, "sign_in");

    const r = await renew(admin.token, { lifetimeDays: 90 });
    assert.equal(r.status, 200, r.text);
    const d = r.json.data;
    assert.equal(d.kind, "app");
    assert.equal(d.app, "MADP");
    assert.equal(d.previous.kind, "sign_in");
    assert.equal(Math.round((new Date(d.expiresAt) - new Date(d.issuedAt)) / DAY), 90);
    const claims = jwt.decode(d.token);
    assert.equal(claims.app, true);
    assert.ok(!("mail" in claims) && !("email" in claims));

    const now = await info(d.token);
    assert.equal(now.status, 200, now.text);
    assert.deepEqual([now.json.data.kind, now.json.data.app, now.json.data.lifetimeDays], ["app", "MADP", 90]);
    // the app shows on Integrated Applications, the token itself is not stored
    const app = await Models.IntegratedApp.findOne({ origin: H.ORIGIN, name: "MADP" }).lean();
    assert.ok(app);
    assert.ok(!JSON.stringify(app).includes(d.token));
    // and it reads live admin data
    assert.equal((await H.call("GET", "/api/v1/admin/members", null, d.token)).status, 200);
});

test("never expires, grace time for the old token, and switching the app off still stops it", async () => {
    const admin = await H.member({ role: "root" });
    const first = (await renew(admin.token, { lifetimeDays: null, label: "MADP never" })).json.data;
    assert.equal(first.expiresAt, null);
    assert.equal(jwt.decode(first.token).exp, undefined);
    assert.equal((await info(first.token)).json.data.expiresAt, null);

    const second = await renew(first.token, { lifetimeDays: 30, previousEndsInMinutes: 5 });
    assert.equal(second.status, 200, second.text);
    assert.equal(second.json.data.previous.kind, "app");
    const left = new Date(second.json.data.previous.endsAt) - Date.now();
    assert.ok(left > 4 * 60000 && left <= 5 * 60000 + 1000);
    // the old token still works during the grace time, shows when it ends, and can't renew a second time
    const old = await info(first.token);
    assert.equal(old.status, 200);
    assert.ok(old.json.data.endsAt);
    assert.equal((await renew(first.token, { lifetimeDays: 30 })).status, 400);

    // grace 0: the old one stops at once
    const third = await renew(second.json.data.token, { lifetimeDays: 30, previousEndsInMinutes: 0 });
    assert.equal(third.status, 200, third.text);
    assert.equal((await info(second.json.data.token)).status, 401);
    assert.equal((await info(first.token)).status, 401);
    const t3 = third.json.data.token;
    assert.equal((await info(t3)).status, 200);

    // switched off on Integrated Applications: every token of the app stops, never-expiring or not
    await Models.IntegratedApp.updateOne({ origin: H.ORIGIN, name: "MADP never" }, { $set: { isActive: false } });
    assert.equal((await info(t3)).status, 401);
    // and an admin can't renew into a switched-off app
    assert.equal((await renew(admin.token, { lifetimeDays: 30, label: "MADP never" })).status, 400);
});

test("a token made on Integrated Applications ends any grace time at once", async () => {
    const admin = await H.member({ role: "root" });
    const a = (await renew(admin.token, { lifetimeDays: 10, label: "MADP grace" })).json.data;
    const b = (await renew(a.token, { lifetimeDays: 10, previousEndsInMinutes: 60 })).json.data;
    assert.equal((await info(a.token)).status, 200);
    const app = await Models.IntegratedApp.findOne({ origin: H.ORIGIN, name: "MADP grace" }).lean();
    const made = await H.call("POST", "/api/v1/user/apps", { _id: String(app._id) }, admin.token);
    assert.equal(made.status, 200, made.text);
    assert.equal((await info(a.token)).status, 401);
    assert.equal((await info(b.token)).status, 401);
});
