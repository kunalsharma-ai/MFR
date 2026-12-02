// Issue #131: GET /api/v1/me/profile returns the member's account with every saved profile answer
//   node --test --test-force-exit tests/me.profile.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { start, Models } from "./helpers/harness.mjs";

const H = await start("mfr_me_profile");
test.after(() => H.stop());
const { Question, Profile } = Models;

test("#131 GET /me/profile returns the account, the answers and the menu", async () => {
    await Question.create({ name: "q-p-1", label: "Q1", type: "radio", category: ["b2c"], origin: H.ORIGIN });
    await Question.create({ name: "q-p-2", label: "Q2", type: "multiselect", category: ["b2c"], origin: H.ORIGIN });
    await Profile.create({ name: "basic", slug: "basic", category: "b2c", pages: [["Basic", "q-p-1", "q-p-2"]], points: 10, origin: H.ORIGIN });
    const m = await H.member({ category: "b2c" });
    const save = await H.call("PATCH", "/api/v1/me/profile", { "q-p-1": "a", "q-p-2": ["x", "y"] }, m.token);
    assert.equal(save.json.status, "success", save.text);

    const r = await H.call("GET", "/api/v1/me/profile", null, m.token);
    assert.equal(r.status, 200, r.text);
    assert.equal(r.json.status, "success", r.text);
    const d = r.json.data;
    assert.equal(d["q-p-1"], "a");
    assert.deepEqual(d["q-p-2"], ["x", "y"]);
    assert.equal(String(d._id), String(m.id));
    assert.ok(typeof d.firstname === "string");
    assert.ok(Array.isArray(d.navbar) && d.navbar.some((l) => l.link === "/member/dashboard"));
    assert.ok(!d.navbar.some((l) => l.link === "/admin/dashboard"), "a member never gets the Admin Zone link");
    assert.equal(d.password, undefined);

    // another member sees only their own answers
    const other = await H.member({ category: "b2c" });
    const o = await H.call("GET", "/api/v1/me/profile", null, other.token);
    assert.equal(o.json.status, "success", o.text);
    assert.equal(o.json.data["q-p-1"], undefined);

    // signed out: refused, not the fallback
    const anon = await H.call("GET", "/api/v1/me/profile", null, null);
    assert.equal(anon.status, 401);
});
