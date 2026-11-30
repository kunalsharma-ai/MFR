// The panel admin API (/api/v1/admin) also takes the panel's admin token (Bearer), so MADP can run its admin screens
// with the same token it syncs with and no shared secret. The token's own brand is the only brand it can touch.
//   node --test --test-force-exit tests/admin.token.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { start, Models } from "./helpers/harness.mjs";

delete process.env.MADP_ADMIN_API_SECRETS;
delete process.env.MADP_ADMIN_API_ORIGINS;
const H = await start("mfr_admin_token");
test.after(() => H.stop());

const ADMIN_LIST = "/api/v1/admin/members";

test("no token and a member's token are refused", async () => {
    // without a token and without a secret the admin API stays switched off
    assert.equal((await H.call("GET", ADMIN_LIST)).status, 404);
    const m = await H.member();
    assert.equal((await H.call("GET", ADMIN_LIST, null, m.token)).status, 403);
});

test("an admin's token reads and changes members of its own brand", async () => {
    const admin = await H.member({ role: "root" });
    const asha = await H.member({ first: "Asha" });
    await Models.Category.create({ name: "b2b", origin: H.ORIGIN });
    // a member of another brand never shows up
    await Models.User.create({ name: { first: "Other", last: "Brand" }, gender: "Male", dob: new Date("1990-01-01"), mail: `o-${Date.now()}@example.com`, timezone: "Asia/Kolkata", category: "b2c", origin: "www.other-brand.example" });

    const list = await H.call("GET", ADMIN_LIST, null, admin.token);
    assert.equal(list.status, 200, list.text);
    const names = JSON.stringify(list.json.data);
    assert.ok(names.includes(asha.id), "own brand member listed");
    assert.ok(!names.includes("Other"), "other brand member not listed");

    const seg = await H.call("POST", `/api/v1/admin/members/${asha.id}/segment`, { category: "b2b", reason: "token write check" }, admin.token);
    assert.equal(seg.status, 200, seg.text);
    assert.equal((await Models.User.findById(asha.id).lean()).category, "b2b");
});

test("an integrated-app token works too", async () => {
    const admin = await H.member({ role: "root" });
    const add = await H.call("PUT", "/api/v1/user/apps", { name: { first: "MADP", last: "app" }, role: "root", gender: "Other" }, admin.token);
    const made = await H.call("POST", "/api/v1/user/apps", { _id: add.json.data._id }, admin.token);
    const res = await H.call("GET", ADMIN_LIST, null, made.json.data.token);
    assert.equal(res.status, 200, res.text);
});

test("a token can't act on another brand", async () => {
    const admin = await H.member({ role: "root" });
    const res = await fetch(`${H.BASE}${ADMIN_LIST}`, {
        headers: { authorization: `Bearer ${admin.token}`, "x-madp-origin": "www.other-brand.example" },
    });
    assert.equal(res.status, 403);
});

test("MADP_ADMIN_API_TOKEN_AUTH=false accepts signed requests only", async () => {
    const admin = await H.member({ role: "root" });
    process.env.MADP_ADMIN_API_TOKEN_AUTH = "false";
    try {
        assert.equal((await H.call("GET", ADMIN_LIST, null, admin.token)).status, 404);
    } finally {
        delete process.env.MADP_ADMIN_API_TOKEN_AUTH;
    }
});
