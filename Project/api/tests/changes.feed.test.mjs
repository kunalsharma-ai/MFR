// Issue #128: MADP changed-since feeds, GET /api/v1/changes/{members|answers|deletions|rewards|responses}
// (same contract as the T2O backend; MADP docs/PANEL_API_CONTRACT.md section 7).
//   node --test --test-force-exit tests/changes.feed.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { start, Models } from "./helpers/harness.mjs";
import { decodeCursor, encodeCursor, pageFilter, clampLimit, SETTLE_MS } from "../app/utils/changesFeed.js";

const H = await start("mfr_changes_feed");
test.after(() => H.stop());

const FEEDS = ["members", "answers", "deletions", "rewards", "responses"];
// the feeds hold back the newest SETTLE_MS, so test rows are moved into the past (raw update: no timestamps)
const age = (Model, filter, ms = 60_000) => Model.collection.updateMany(filter, { $set: { updatedAt: new Date(Date.now() - ms) } });
const get = (feed, q, token) => H.call("GET", `/api/v1/changes/${feed}${q ? `?${q}` : ""}`, null, token);

test("pure helpers: cursor round trip, limits, settle window, bad input", () => {
    const at = new Date("2026-11-30T10:00:00.000Z");
    const c = encodeCursor(at, "64b000000000000000000001");
    assert.deepEqual(decodeCursor(c), { at, id: "64b000000000000000000001" });
    assert.throws(() => decodeCursor("nope"), /Invalid cursor/);
    assert.equal(clampLimit("5000", "members"), 500);
    assert.equal(clampLimit("x", "answers"), 200);
    const now = new Date("2026-11-30T10:00:10.000Z");
    const f = pageFilter({ origin: "o", since: "2026-11-30T09:00:00Z", now });
    assert.equal(f.updatedAt.$lte.getTime(), now.getTime() - SETTLE_MS);
    assert.equal(f.updatedAt.$gte.toISOString(), "2026-11-30T09:00:00.000Z");
    assert.throws(() => pageFilter({ origin: "o", since: "yesterday" }), /Invalid since/);
    assert.throws(() => pageFilter({ since: "2026-11-30" }), /Missing tenant/);
});

test("only admins and app tokens can read the feeds", async () => {
    const m = await H.member();
    for (const f of FEEDS) {
        assert.equal((await get(f)).status, 401, f);
        assert.equal((await get(f, "", m.token)).status, 403, f);
    }
    const admin = await H.member({ role: "root" });
    for (const f of FEEDS) {
        const r = await get(f, "", admin.token);
        assert.equal(r.status, 200, `${f}: ${r.text}`);
        assert.ok(Array.isArray(r.json.data.items));
        assert.equal(typeof r.json.data.more, "boolean");
    }
    assert.equal((await get("members", "cursor=bad", admin.token)).status, 400);
    assert.equal((await get("members", "since=not-a-date", admin.token)).status, 400);
});

test("members feed pages with a moving cursor, holds back fresh writes, hides secrets, marks staff", async () => {
    const admin = await H.member({ role: "root" });
    const a = await H.member({ extra: { parent: { consent: true, email: "guardian@example.com", phone: "999" } } });
    const b = await H.member();
    await Models.User.updateOne({ _id: b.id }, { $set: { memberStatus: "suspended", isDeleted: true } });
    await age(Models.User, { origin: H.ORIGIN });
    // another brand's member is never read
    await Models.User.collection.insertOne({ mail: "x@other.example", origin: "other.example", category: "b2c", updatedAt: new Date(Date.now() - 60_000) });
    const fresh = await H.member(); // written just now: held back

    const seen = [];
    let cursor = "";
    for (let i = 0; i < 20; i++) {
        const r = await get("members", `limit=2${cursor ? `&cursor=${cursor}` : ""}`, admin.token);
        assert.equal(r.status, 200, r.text);
        assert.ok(r.json.data.items.length <= 2);
        seen.push(...r.json.data.items);
        cursor = r.json.data.cursor;
        if (!r.json.data.more) break;
    }
    const ids = seen.map((u) => u._id);
    assert.equal(new Set(ids).size, ids.length, "no member twice");
    assert.ok(ids.includes(a.id) && ids.includes(b.id) && ids.includes(admin.id));
    assert.ok(!ids.includes(fresh.id), "the newest 5 seconds are held back");
    assert.ok(seen.every((u) => u.mail !== "x@other.example"));
    const A = seen.find((u) => u._id === a.id);
    assert.equal(A.parent.consent, true);
    assert.equal(A.parent.email, undefined);
    assert.equal(A.password, undefined);
    assert.equal(A.role, undefined);
    assert.equal(A.isStaff, false);
    assert.equal(seen.find((u) => u._id === admin.id).isStaff, true);
    const B = seen.find((u) => u._id === b.id);
    assert.equal(B.isDeleted, true);
    assert.equal(B.memberStatus, "suspended");

    // caught up: the same cursor comes back with nothing new
    const again = await get("members", `cursor=${cursor}`, admin.token);
    assert.equal(again.json.data.items.length, 0);
    assert.equal(again.json.data.cursor, cursor);
    // since, without a cursor
    const later = await get("members", `since=${new Date(Date.now() + 60_000).toISOString()}`, admin.token);
    assert.equal(later.json.data.items.length, 0);
});

test("answers, rewards and responses feeds", async () => {
    const admin = await H.member({ role: "root" });
    const m = await H.member();
    await Models.Answers.create([
        { user: m.id, question: "household-size", answer: ["4"], origin: H.ORIGIN },
        { user: m.id, question: "firstname", answer: ["Ann"], origin: H.ORIGIN },
        { user: m.id, question: "add-phone2", answer: ["123"], origin: H.ORIGIN },
    ]);
    await Models.Reward.create({ user: m.id, category: "profile", key: "profile:home", name: "Home", points: 50, remarks: "secret note", origin: H.ORIGIN });
    await Models.Response.create({ user: m.id, survey: { name: "S1", slug: "s1" }, status: "complete", points: 70, loi: 12, telemetry: [{ key: "ip", value: "1.2.3.4" }], origin: H.ORIGIN });
    for (const M of [Models.Answers, Models.Reward, Models.Response]) await age(M, { origin: H.ORIGIN });

    const ans = (await get("answers", "limit=1000", admin.token)).json.data.items.filter((x) => x.user === m.id);
    assert.deepEqual(ans.map((x) => x.question), ["household-size"]);
    assert.deepEqual(ans[0].answer, ["4"]);

    const rw = (await get("rewards", "", admin.token)).json.data.items.find((x) => x.user === m.id);
    assert.equal(rw.points, 50);
    assert.equal(rw.profile, "home");
    assert.equal(rw.title, "Home");
    assert.equal(rw.status, "credited");
    assert.ok(!JSON.stringify(rw).includes("secret note"));

    const rs = (await get("responses", "", admin.token)).json.data.items.find((x) => x.user === m.id);
    assert.equal(rs.survey, "s1");
    assert.equal(rs.status, "complete");
    assert.equal(rs.points, 70);
    assert.equal(rs.telemetry, undefined);
});

test("deleting a member or resetting answers writes a tombstone", async () => {
    const admin = await H.member({ role: "root" });
    const gone = await H.member();
    const reset = await H.member();
    await Models.Answers.create({ user: reset.id, question: "household-size", answer: ["2"], origin: H.ORIGIN });

    const del = await H.call("DELETE", `/api/v1/user/${gone.id}`, null, admin.token);
    assert.equal(del.status, 200, del.text);
    const ref = await H.call("POST", "/api/v1/user/refresh", { user: reset.id }, admin.token);
    assert.equal(ref.status, 200, ref.text);
    assert.equal(await Models.Answers.countDocuments({ user: reset.id }), 0);
    // a member of another brand cannot be reset from this one
    const other = await Models.User.collection.insertOne({ mail: "y@other.example", origin: "other.example", category: "b2c" });
    assert.notEqual((await H.call("POST", "/api/v1/user/refresh", { user: String(other.insertedId) }, admin.token)).status, 200);

    await age(Models.Tombstone, { origin: H.ORIGIN });
    const items = (await get("deletions", "", admin.token)).json.data.items;
    assert.ok(items.some((t) => t.kind === "member" && t.user === gone.id));
    assert.ok(items.some((t) => t.kind === "answers" && t.user === reset.id));
    assert.ok(items.every((t) => t._id && t.at && Object.keys(t).length === 4));
});

test("the feed indexes exist on User, Answers, Response, Reward and Tombstone", async () => {
    for (const M of [Models.User, Models.Answers, Models.Response, Models.Reward, Models.Tombstone]) {
        const idx = await M.collection.indexes();
        assert.ok(idx.some((i) => JSON.stringify(i.key) === JSON.stringify({ origin: 1, updatedAt: 1, _id: 1 })), M.modelName);
    }
});
