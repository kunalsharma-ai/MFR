// MADP Panel API Contract 1.18.0, admin.social_rewards: Social Media Rewards (app/member/socialRewards.js). Real routes
// and MongoDB: what a member can send, what MADP sets and decides, and that points are credited once.
//   MONGO_URL=mongodb://127.0.0.1:27017/mfr_social_rewards node --test --test-force-exit tests/madp.social-rewards.test.mjs
import test from "node:test";
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import assert from "node:assert/strict";

process.env.JWT_SECRET = process.env.JWT_SECRET || "test-secret";
const SECRET = "test-admin-secret-0123456789abcdef";
const ORIGIN = "www.myfrequentrewards.com", OTHER = "www.myhealthopinions.com";
const CATEGORY = "b2c";
const TEEN = "b2c-minor";
const CONTRACT_FILE = "../app/admin/contract.js";
process.env.MFR_SOCIAL_SHOTS = fs.mkdtempSync(path.join(os.tmpdir(), "social-rewards-"));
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

await mongoose.connect(process.env.MONGO_URL || "mongodb://127.0.0.1:27017/mfr_social_rewards");
await mongoose.connection.db.dropDatabase();
const IndexModels = await import("../app/model/index.js");
await Promise.all(Object.values(IndexModels).map((m) => m.init?.().then(() => m.createIndexes()).catch(() => {})));
const app = express();
app.use([express.json({ type: (req) => !req.url.startsWith("/api/v1/admin/") && /json/i.test(req.headers["content-type"] || "") }), cookieParser(), fileUpload(), setOrigin, appRoute]);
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
    const packed = data instanceof FormData ? new Response(data) : null; // multipart, with a screenshot
    const body = packed ? Buffer.from(await packed.arrayBuffer()) : data ? Buffer.from(JSON.stringify(data)) : null;
    return new Promise((resolve, reject) => {
        const headers = { host: ORIGIN, ...(tok ? { authorization: `Bearer ${tok}` } : {}), ...(body ? { "content-type": packed ? packed.headers.get("content-type") : "application/json", "content-length": body.length } : {}) };
        const r = http.request({ host: "127.0.0.1", port: PORT, method, path: `/api/v1${p}`, headers }, (res) => {
            let s = ""; res.on("data", (c) => (s += c)); res.on("end", () => { let j = {}; try { j = JSON.parse(s); } catch { /* not json */ } resolve({ status: res.statusCode, body: j }); });
        });
        r.on("error", reject);
        if (body) r.write(body);
        r.end();
    });
}
const db = mongoose.connection.db;
const up = true;
const person = async (first, more = {}) => (await db.collection("User").insertOne({ origin: ORIGIN, isActive: true, isDeleted: false, createdAt: new Date(), updatedAt: new Date(), name: { first, last: "Demo" }, mail: `${first.toLowerCase()}@example.invalid`, category: CATEGORY, ...more })).insertedId;
const teenToken = generate({ _id: String(await person("Tara", { category: TEEN })), origin: ORIGIN });
const asha = await person("Asha"), ravi = await person("Ravi");
const ashaToken = generate({ _id: String(asha), origin: ORIGIN }), raviToken = generate({ _id: String(ravi), origin: ORIGIN });
/** What the member's balance got from this feature. */
const ledger = async (user) => (await db.collection("Reward").find({ user, category: "social" }).toArray()).reduce((n, r) => n + r.points, 0);
const oldFollow = (user, platform) => db.collection("SocialFollow").insertOne({ origin: ORIGIN, platform: platform.toLowerCase(), user, socialId: "@asha", screenshot: "", status: "approved", points: 50, isActive: true, isDeleted: false });

const REASON = "Demo reason for the test";
const HOUR = 60 * 60 * 1000, DAY = 24 * HOUR;
const PNG = Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), Buffer.alloc(64, 7)]);
const form = (fields, shot) => {
    const f = new FormData();
    for (const [k, v] of Object.entries(fields)) f.append(k, v);
    if (shot) f.append("screenshot", new Blob([shot], { type: "image/png" }), "shot.png");
    return f;
};
const section = async (tok) => (await member("GET", "/me/social-rewards", tok)).body.data;
const popup = async (tok) => (await member("GET", "/me/social-rewards/popup", tok)).body.data;
const did = async (tok, event) => (await member("POST", "/me/social-rewards/popup", tok, { event })).body.data;
const send = (tok, fields, shot) => member("POST", "/me/social-rewards", tok, form(fields, shot));
const settings = async () => (await call("GET", "/social-rewards/settings")).body.data;
/** Saves the current settings with `change` on top; `acts` changes single activities. */
const save = async (change = {}, acts = {}, opt) => {
    const { live, activities, accounts, tag, waitDays, teensConfirmed, popup: p } = await settings();
    return call("PUT", "/social-rewards/settings", { live, accounts, tag, waitDays, teensConfirmed, popup: p, activities: activities.map((a) => ({ ...a, ...acts[a.key] })), reason: REASON, ...change }, opt);
};
const act = (id, action, more = {}) => call("POST", `/social-rewards/${id}/status`, { action, reason: REASON, ...more });
const submissions = () => db.collection("SocialReward");
/** Moves a submission back in time, as if `days` days had passed. */
const age = async (id, days) => {
    const d = await submissions().findOne({ _id: new mongoose.Types.ObjectId(id) });
    const back = (v) => new Date(v.getTime() - days * DAY);
    await submissions().updateOne({ _id: d._id }, { $set: { submittedAt: back(d.submittedAt), keepUntil: back(d.keepUntil), dueAt: back(d.dueAt) } });
};
const TX = "0b7e6a52-3a3f-4a55-9d0c-0c1a2b3c4d5e";
const VIDEO = { activity: "video", platform: "youtube", url: "https://youtu.be/AbCdEfGhI_1?si=share", comment: "My demo video" };

test("links: one key per post, however it is written; profiles and other sites are refused", async () => {
    const { readLink, readHandle, onPlatform } = await import("../app/member/socialLinks.js");
    const key = (p, u) => readLink(p, u)?.key ?? null;
    for (const u of ["https://www.youtube.com/watch?v=AbCdEfGhI_1&t=3", "https://youtu.be/AbCdEfGhI_1", "https://youtube.com/shorts/AbCdEfGhI_1?feature=share", "https://m.youtube.com/watch?app=desktop&v=AbCdEfGhI_1"]) assert.equal(key("youtube", u), "youtube:AbCdEfGhI_1", u);
    for (const u of ["https://www.instagram.com/reel/C1abcDEF2gh/?igsh=x", "https://instagram.com/demo.member/p/C1abcDEF2gh", "https://www.instagram.com/reels/C1abcDEF2gh/"]) assert.equal(key("instagram", u), "instagram:C1abcDEF2gh", u);
    assert.equal(key("x", "https://twitter.com/demo/status/1234567890123?s=20"), key("x", "https://x.com/demo/status/1234567890123"));
    assert.equal(key("linkedin", "https://www.linkedin.com/posts/demo_hello-activity-7123456789012345678-abcd?utm=1"), key("linkedin", "https://www.linkedin.com/feed/update/urn:li:activity:7123456789012345678/"));
    assert.equal(key("facebook", "https://www.facebook.com/watch/?v=1234567890"), key("facebook", "https://facebook.com/demo.page/videos/1234567890/"));
    assert.equal(key("facebook", "https://www.facebook.com/share/r/1AbCdEfG/"), "facebook:1AbCdEfG");
    for (const [p, u] of [["instagram", "https://www.instagram.com/demo.member/"], ["youtube", "https://www.youtube.com/@demo"], ["x", "https://x.com/demo"], ["facebook", "https://www.facebook.com/demo.page"], ["linkedin", "https://www.linkedin.com/in/demo"], ["youtube", "https://youtube.com.evil.example/watch?v=AbCdEfGhI_1"], ["instagram", "https://user:pw@instagram.com/p/C1abcDEF2gh"], ["instagram", "javascript:alert(1)"], ["x", "not a link"]]) assert.equal(readLink(p, u), null, u);
    assert.equal(readHandle("instagram", "@Demo.Member").key, readHandle("instagram", "https://www.instagram.com/demo.member/").key);
    assert.equal(readHandle("instagram", "https://evil.example/demo"), null);
    assert.equal(onPlatform("youtube", "https://www.youtube.com/@demo"), true);
    assert.equal(onPlatform("youtube", "https://example.com/@demo"), false);
});

test("discovery declares admin.social_rewards on contract 1.18.0", async () => {
    const { CONTRACT_VERSION, CAPABILITIES } = await import(CONTRACT_FILE);
    assert.ok(["1.18.0", "1.19.0", "1.20.0", "1.21.0", "1.22.0", "1.23.0", "1.24.0", "1.25.0", "1.26.0"].includes(CONTRACT_VERSION));
    assert.ok(CAPABILITIES.includes("admin.social_rewards"));
});

test("start values: not live, posts, videos and stories on for adults, follows, shares and teens off", async (t) => {
    if (!up) return t.skip("no MongoDB");
    await db.collection("Profile").insertMany([CATEGORY, TEEN].map((category) => ({ origin: ORIGIN, isActive: true, isDeleted: false, slug: `demo-${category.replace(/ /g, "-")}`, name: "Demo", category, pages: [] })));
    const s = await settings();
    assert.equal(s.live, false);
    assert.deepEqual(s.activities.map((a) => [a.key, a.points, a.on.includes(CATEGORY)]), [["video", 300, true], ["post", 200, true], ["story", 150, true], ["subscribe", 150, false], ["follow", 100, false], ["share", 100, false]]);
    assert.ok(!s.activities.some((a) => a.on.includes(TEEN)) && !s.popup.on.includes(TEEN));
    assert.equal(s.waitDays, 7);
    assert.equal(s.accounts.length, 5);
    assert.deepEqual(await section(ashaToken), { show: false });
    assert.deepEqual(await popup(ashaToken), { show: false, section: false, open: false });
    assert.equal((await send(ashaToken, VIDEO)).status, 403);
});

test("MADP's settings are checked before they are saved", async (t) => {
    if (!up) return t.skip("no MongoDB");
    const refused = async (r, code = "invalid_value") => { const x = await r; assert.equal(x.status, 400, JSON.stringify(x.body)); assert.equal(x.body.error?.code ?? x.body.code, code, JSON.stringify(x.body)); };
    await refused(save({ reason: "no" }), "reason_required");
    await refused(save({}, { video: { points: 0 } }));
    await refused(save({}, { video: { points: 10.5 } }));
    await refused(save({}, { video: { on: ["nobody"] } }));
    await refused(save({}, { post: { keepHours: 200 } }));
    await refused(save({ accounts: [{ platform: "instagram", url: "https://evil.example/x" }] }));
    await refused(save({ live: true, accounts: [] }));
    await refused(save({ activities: [] }));
    await refused(save({}, { post: { on: [TEEN] } }), "teens_not_confirmed");
    const r = await save({ live: true, tag: "@demo #ad" }, { video: { points: 320 } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.data.live, true);
    assert.equal(r.body.data.activities.find((a) => a.key === "video").points, 320);
    assert.equal((await call("GET", "/social-rewards/settings", null, { as: OTHER })).body.data.live, false, "another brand keeps its own");
});

test("the section shows the live points and what each activity needs", async (t) => {
    if (!up) return t.skip("no MongoDB");
    const s = await section(ashaToken);
    assert.equal(s.show, true);
    assert.deepEqual(s.activities.map((a) => a.key), ["video", "post", "story"]);
    assert.equal(s.activities[0].points, 320);
    assert.equal(s.tag, "@demo #ad");
    assert.deepEqual(s.submissions, []);
    assert.equal((await member("GET", "/me/social-rewards", null)).status, 401);
});

test("a member's submission is validated in plain words", async (t) => {
    if (!up) return t.skip("no MongoDB");
    const no = async (fields, shot, status, words) => { const r = await send(ashaToken, fields, shot); assert.equal(r.status, status, JSON.stringify(r.body)); assert.match(r.body.message, words); };
    await no({ ...VIDEO, activity: "follow" }, null, 422, /activit/);
    await no({ ...VIDEO, platform: "myspace" }, null, 422, /platform/);
    await no({ ...VIDEO, url: "" }, null, 422, /public link/);
    await no({ ...VIDEO, url: "https://www.youtube.com/@demo" }, null, 422, /post itself/);
    await no({ ...VIDEO, comment: "x".repeat(501) }, null, 422, /500/);
    await no({ activity: "story", platform: "instagram" }, null, 422, /screenshot/);
    await no({ activity: "story", platform: "instagram" }, Buffer.from("<svg onload=alert(1)>........."), 422, /JPG, PNG or WebP/);
    assert.equal(await submissions().countDocuments({}), 0);
});

let video;
test("a post is sent once: again, by someone else, or twice at the same moment is refused", async (t) => {
    if (!up) return t.skip("no MongoDB");
    const both = await Promise.all([send(ashaToken, VIDEO), send(ashaToken, { ...VIDEO, url: "https://www.youtube.com/watch?v=AbCdEfGhI_1" })]);
    assert.deepEqual(both.map((r) => r.status).sort(), [200, 409], JSON.stringify(both.map((r) => r.body)));
    video = both.find((r) => r.status === 200).body.data;
    assert.equal(video.status, "submitted");
    assert.equal(video.points, 320);
    assert.equal(new Date(video.dueAt) - new Date(video.submittedAt), 7 * DAY);
    assert.equal(new Date(video.keepUntil) - new Date(video.submittedAt), 168 * HOUR);
    const r = await send(raviToken, { ...VIDEO, url: "https://www.youtube.com/shorts/AbCdEfGhI_1" });
    assert.equal(r.status, 409);
    assert.match(r.body.message, /already sent/);
});

test("MADP lists and opens submissions, of its own brand only, with a masked address", async (t) => {
    if (!up) return t.skip("no MongoDB");
    const l = (await call("GET", "/social-rewards?status=waiting")).body.data;
    assert.equal(l.total, 1);
    assert.equal(l.items[0].linkKey, "youtube:AbCdEfGhI_1");
    assert.ok(!JSON.stringify(l).includes("asha@example.invalid"));
    assert.equal((await call("GET", "/social-rewards?status=nonsense")).status, 400);
    assert.equal((await call("GET", `/social-rewards/${video.id}`)).body.data.id, video.id);
    assert.equal((await call("GET", `/social-rewards/${video.id}`, null, { as: OTHER })).status, 404);
    assert.equal((await call("GET", "/social-rewards?due=1")).body.data.total, 0);
});

test("points: only after approval, only after the waiting days, once per transaction id", async (t) => {
    if (!up) return t.skip("no MongoDB");
    const credit = (more = {}) => act(video.id, "credit", { points: 250, transactionId: TX, ...more });
    assert.equal((await act(video.id, "check")).body.data.after.status, "under_verification");
    assert.equal((await credit()).status, 409, "not approved yet");
    assert.equal((await act(video.id, "approve", { points: 250 })).status, 400, "needs a transaction id");
    assert.equal((await act(video.id, "approve", { points: 250, transactionId: TX, reason: "x" })).status, 400);
    const a = await act(video.id, "approve", { points: 250, transactionId: TX });
    assert.equal(a.status, 200, JSON.stringify(a.body));
    const early = await credit();
    assert.equal(early.status, 409);
    assert.match(JSON.stringify(early.body), /too_early/);
    assert.equal(await ledger(asha), 0);
    const mine = (await section(ashaToken)).submissions[0];
    assert.equal(mine.status, "approved");
    assert.equal(mine.reason, "", "the admin's note on an approval stays with MADP");
    assert.equal(mine.transactionId, null);

    await age(video.id, 7);
    assert.equal((await call("GET", "/social-rewards?status=approved&due=1")).body.data.total, 1);
    assert.equal((await credit({ transactionId: "another-transaction-1" })).status, 409);
    assert.equal((await credit({ points: 999 })).status, 409);
    const many = await Promise.all([credit(), credit(), credit()]);
    assert.ok(many.some((r) => r.status === 200), JSON.stringify(many.map((r) => r.body)));
    const again = await credit();
    assert.equal(again.status, 200);
    assert.equal(again.body.data.credited, false);
    assert.equal(await ledger(asha), 250);
    const s = await section(ashaToken);
    assert.equal(s.submissions[0].status, "credited");
    assert.equal(s.submissions[0].transactionId, TX);
    assert.deepEqual(s.totals, { credited: 250, waiting: 0 });
    assert.equal((await act(video.id, "reject")).status, 409, "credited is final");
    const points = (await call("GET", `/members/${asha}/ledger`)).body.data;
    assert.match(JSON.stringify(points), /Social media reward: video on youtube/);
});

test("a credit that stopped half-way is finished by the next call, without a second line", async (t) => {
    if (!up) return t.skip("no MongoDB");
    await submissions().updateOne({ _id: new mongoose.Types.ObjectId(video.id) }, { $set: { status: "reward_processing" }, $unset: { creditedAt: "" } });
    const r = await act(video.id, "credit", { points: 250, transactionId: TX });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.data.credited, false);
    assert.equal(await ledger(asha), 250);
    assert.equal((await submissions().findOne({ _id: new mongoose.Types.ObjectId(video.id) })).status, "credited");
});

test("a story: 24 hours public, points after 7 days; sent back, corrected and rejected with the reason", async (t) => {
    if (!up) return t.skip("no MongoDB");
    const story = (await send(raviToken, { activity: "story", platform: "instagram" }, PNG)).body.data;
    assert.equal(new Date(story.keepUntil) - new Date(story.submittedAt), 24 * HOUR);
    assert.equal(new Date(story.dueAt) - new Date(story.submittedAt), 7 * DAY);
    const shot = (await call("GET", `/social-rewards/${story.id}`)).body.data.screenshot;
    assert.equal(shot.contentType, "image/png");
    assert.ok(Buffer.from(shot.data, "base64").equals(PNG));
    // a new image starts with empty folders: the screenshot is still there, because the database keeps it
    for (const f of fs.readdirSync(process.env.MFR_SOCIAL_SHOTS)) fs.unlinkSync(path.join(process.env.MFR_SOCIAL_SHOTS, f));
    assert.deepEqual((await call("GET", `/social-rewards/${story.id}`)).body.data.screenshot, shot);

    await age(story.id, 2);
    assert.equal((await act(story.id, "resubmit", { reason: "Please show the whole story" })).status, 200);
    let mine = (await section(raviToken)).submissions[0];
    assert.equal(mine.status, "resubmit");
    assert.equal(mine.reason, "Please show the whole story");
    assert.equal((await send(ashaToken, { id: story.id }, PNG)).status, 404, "only their own");
    const same = await send(raviToken, { id: story.id }, PNG);
    assert.equal(same.status, 200, JSON.stringify(same.body));
    assert.equal(same.body.data.submittedAt, mine.submittedAt, "same post: the days go on");
    await act(story.id, "resubmit");
    const other = await send(raviToken, { id: story.id, url: "https://www.instagram.com/p/C9zzzYYY8xx/" });
    assert.ok(new Date(other.body.data.submittedAt) > new Date(mine.submittedAt), "another post: the days start again");
    assert.equal((await send(raviToken, { id: story.id }, PNG)).status, 409);

    await act(story.id, "reject", { reason: "The story is not about us" });
    mine = (await section(raviToken)).submissions[0];
    assert.equal(mine.status, "rejected");
    assert.equal(mine.reason, "The story is not about us");
    assert.equal(await ledger(ravi), 0);
    assert.equal((await send(raviToken, { activity: "post", platform: "instagram", url: "https://www.instagram.com/p/C9zzzYYY8xx/" })).status, 200, "a rejected link may be sent again");
});

test("the monthly limit counts what was not rejected", async (t) => {
    if (!up) return t.skip("no MongoDB");
    await save({}, { post: { perMonth: 1 } });
    const r = await send(raviToken, { activity: "post", platform: "x", url: "https://x.com/demo/status/1234567890" });
    assert.equal(r.status, 409);
    assert.match(r.body.message, /limit/);
    assert.equal((await section(raviToken)).activities.find((a) => a.key === "post").left, 0);
    await save({}, { post: { perMonth: 4 } });
});

test("follows, when MADP switches them on: once per account, also when the older card already paid it", async (t) => {
    if (!up) return t.skip("no MongoDB");
    await save({}, { follow: { on: [CATEGORY] } });
    await oldFollow(asha, "Instagram");
    const follow = (tok, handle, platform = "instagram") => send(tok, { activity: "follow", platform, handle }, PNG);
    assert.equal((await follow(ashaToken, "@asha")).status, 409);
    assert.equal((await follow(raviToken, "")).status, 422);
    assert.equal((await follow(raviToken, "@ravi")).status, 200);
    assert.equal((await follow(raviToken, "@ravi.two")).status, 409);
    const taken = await follow(ashaToken, "https://x.com/Ravi", "x");
    assert.equal(taken.status, 200, "another platform is another account");
    assert.equal((await follow(raviToken, "ravi", "x")).status, 409, "another member's account name");
    assert.deepEqual((await section(raviToken)).activities.find((a) => a.key === "follow").done, ["instagram"]);
    const old = await member("POST", "/follow-social/verify", raviToken, form({ platform: "Facebook", socialId: "ravi" }, PNG));
    assert.equal(old.status, 409);
    assert.match(old.body.message, /Social Media Rewards/);
});

test("an inactive member is not credited", async (t) => {
    if (!up) return t.skip("no MongoDB");
    const id = (await send(raviToken, { activity: "video", platform: "youtube", url: "https://youtu.be/ZZZZZZZZZZ1" })).body.data.id;
    await act(id, "approve", { points: 100, transactionId: "tx-inactive-member-01" });
    await age(id, 8);
    await db.collection("User").updateOne({ _id: ravi }, { $set: { memberStatus: "deleted" } });
    const r = await act(id, "credit", { points: 100, transactionId: "tx-inactive-member-01" });
    await db.collection("User").updateOne({ _id: ravi }, { $unset: { memberStatus: "" } });
    assert.equal(r.status, 409);
    assert.match(JSON.stringify(r.body), /member_inactive/);
    assert.equal(await ledger(ravi), 0);
    assert.equal((await act(id, "recheck")).body.data.after.status, "under_verification");
});

test("teens: off until the wording is confirmed, and then only with the guardian's consent", async (t) => {
    if (!up) return t.skip("no MongoDB");
    assert.deepEqual(await section(teenToken), { show: false });
    const r = await save({ teensConfirmed: true }, { post: { on: [CATEGORY, TEEN] } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.deepEqual(await section(teenToken), { show: false }, "no consent yet");
    assert.equal((await send(teenToken, { activity: "post", platform: "x", url: "https://x.com/demo/status/99999999" })).status, 403);
});

test("the launch pop-up: once a day, quiet after Later, never after the section was opened, after the profile pop-up", async (t) => {
    if (!up) return t.skip("no MongoDB");
    const back = (days) => db.collection("SocialRewardPrompt").updateOne({ user: String(asha) }, [{ $set: { lastShownAt: { $subtract: ["$lastShownAt", days * DAY] }, laterUntil: { $cond: [{ $eq: [{ $type: "$laterUntil" }, "date"] }, { $subtract: ["$laterUntil", days * DAY] }, "$$REMOVE"] } } }]);
    await db.collection("ProfilePrompt").insertOne({ origin: ORIGIN, user: String(asha), lastShownAt: new Date() });
    assert.equal((await popup(ashaToken)).show, false, "the profile pop-up was just shown");
    await db.collection("ProfilePrompt").deleteMany({});
    const p = await popup(ashaToken);
    assert.equal(p.show, true);
    assert.match(p.title, /^NEW! Earn Rewards by Engaging/);
    assert.deepEqual(p.offers[0], { key: "video", points: 320 });
    await did(ashaToken, "shown");
    assert.equal((await popup(ashaToken)).show, false);
    await did(ashaToken, "later");
    await back(2);
    assert.equal((await popup(ashaToken)).show, false, "Later: three days quiet");
    await back(2);
    assert.equal((await popup(ashaToken)).show, true);
    await did(ashaToken, "open");
    const after = await popup(ashaToken);
    assert.equal(after.show, false);
    assert.equal(after.open, true, "the way in stays on the dashboard");
    const seg = (await settings()).segments.find((s) => s.category === CATEGORY);
    assert.deepEqual([seg.saw, seg.opened, seg.later], [1, 1, 1]);
});

test("switched off again: nothing new can be sent, but members still see what they sent", async (t) => {
    if (!up) return t.skip("no MongoDB");
    await save({ live: false });
    const s = await section(ashaToken);
    assert.equal(s.show, true);
    assert.equal(s.open, false);
    assert.deepEqual(s.activities, []);
    assert.ok(s.submissions.length > 0);
    assert.deepEqual(await popup(ashaToken), { show: false, section: true, open: false });
    assert.equal((await send(ashaToken, { ...VIDEO, url: "https://youtu.be/YYYYYYYYYY1" })).status, 403);
});

test("a purged member's submissions go too", async (t) => {
    if (!up) return t.skip("no MongoDB");
    const { forget } = await import("../app/member/socialRewards.js");
    await forget(ORIGIN, asha);
    assert.equal(await submissions().countDocuments({ user: asha }), 0);
    assert.ok((await submissions().countDocuments({})) > 0);
});
