// Profile photo limit (Dec 2026): a member's profile picture is cropped and shrunk in the browser, and the API refuses
// a saved photo whose stored file is over 200 KB or is not an image (app/member/profilePhoto.js).
//   node --test --test-force-exit tests/profile.photo.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";

// a stand-in for the storage service: /storage/<n>.<ext> answers with a file of n bytes
const WEBP = (n) => { const b = Buffer.alloc(n, 7); b.write("RIFF", 0, "ascii"); b.write("WEBP", 8, "ascii"); return b; };
const storage = http.createServer((req, res) => {
    const m = /^\/storage\/1\/images\/(\d+)(-text)?\.(webp|png|jpg)$/.exec(req.url);
    if (!m) { res.statusCode = 404; return res.end(); }
    const body = m[2] ? Buffer.alloc(Number(m[1]), 65) : WEBP(Number(m[1]));
    res.setHeader("Content-Type", "image/webp");
    res.end(body);
});
await new Promise((r) => storage.listen(0, "127.0.0.1", r));
const STORAGE = `http://127.0.0.1:${storage.address().port}`;
process.env.STORAGE_INTERNAL_URL = STORAGE;
test.after(() => storage.close());

const { checkProfilePhoto, storagePath, sniffImage, PHOTO_MAX_BYTES } = await import("../app/member/profilePhoto.js");
const LIMIT = PHOTO_MAX_BYTES;

test("the limit is 200 KB", () => assert.equal(LIMIT, 200 * 1024));

test("only storage paths are accepted, relative or as a full URL", () => {
    assert.equal(storagePath("/storage/1/images/abc-1.webp"), "/storage/1/images/abc-1.webp");
    assert.equal(storagePath("https://www.myfrequentrewards.com/storage/1/images/abc.webp"), "/storage/1/images/abc.webp");
    for (const bad of ["https://evil.example/x.webp", "/storage/../etc/passwd.png", "/storage/1/a.gif", "/api/v1/me", "javascript:alert(1)", "/storage//x.png"]) {
        assert.equal(storagePath(bad), null, bad);
    }
});

test("removing the photo or keeping the default placeholder is always allowed", async () => {
    assert.equal(await checkProfilePhoto(null), null);
    assert.equal(await checkProfilePhoto(""), null);
    assert.equal(await checkProfilePhoto("/images/logo/user.png"), "/images/logo/user.png");
});

test("a stored photo of 200 KB or less is saved", async () => {
    assert.equal(await checkProfilePhoto(`/storage/1/images/${LIMIT}.webp`), `/storage/1/images/${LIMIT}.webp`);
    assert.equal(await checkProfilePhoto("/storage/1/images/40000.webp"), "/storage/1/images/40000.webp");
});

test("a stored photo over 200 KB is refused with 413 photo_too_large", async () => {
    await assert.rejects(checkProfilePhoto(`/storage/1/images/${LIMIT + 1}.webp`), (e) => e.code === "photo_too_large" && e.status === 413 && e.expose === true);
    await assert.rejects(checkProfilePhoto("https://x.example/storage/1/images/600000.webp"), (e) => e.code === "photo_too_large");
});

test("a missing file, a non-image or an outside URL is refused", async () => {
    await assert.rejects(checkProfilePhoto("/storage/1/images/nothere.webp"), (e) => e.code === "photo_missing");
    await assert.rejects(checkProfilePhoto("/storage/1/images/5000-text.png"), (e) => e.code === "photo_type");
    await assert.rejects(checkProfilePhoto("https://evil.example/me.jpg"), (e) => e.code === "photo_invalid");
    await assert.rejects(checkProfilePhoto({ url: "/storage/1/images/1.webp" }), (e) => e.code === "photo_invalid");
});

test("storage not reachable: refused as 'try again', unless the check is switched off", async () => {
    await assert.rejects(checkProfilePhoto("/storage/1/images/100.webp", { base: "http://127.0.0.1:1" }), (e) => e.code === "photo_unchecked" && e.status === 503);
    assert.ok(await checkProfilePhoto("/storage/1/images/100.webp", { base: "http://127.0.0.1:1", env: { PROFILE_PHOTO_CHECK: "off" } }));
});

test("image types are read from the file's own bytes", () => {
    assert.equal(sniffImage(WEBP(20)), "webp");
    assert.equal(sniffImage(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0])), "jpg");
    assert.equal(sniffImage(Buffer.from("<svg xmlns='x'></svg>")), null);
});

// The routes, with a real database (skipped when MongoDB is not running).
let H = null;
try {
    const { start } = await import("./helpers/harness.mjs");
    H = await start("mfr_profile_photo");
} catch (e) {
    console.log(`# route tests skipped: ${e.message}`);
}
test.after(() => H?.stop());

test("PUT /api/v1/me and PUT /api/v1/user/:id refuse a member photo over 200 KB", { skip: !H && "no MongoDB" }, async () => {
    const m = await H.member({ category: "b2c" });
    const ok = await H.call("PUT", "/api/v1/me", { profilePicture: "/storage/1/images/90000.webp" }, m.token);
    assert.equal(ok.json.status, "success", ok.text);
    const { User } = await import("../app/model/index.js");
    const u = await User.findById(m.id).lean();
    assert.equal(u.profilePicture, "/storage/1/images/90000.webp");

    const big = await H.call("PUT", "/api/v1/me", { profilePicture: `/storage/1/images/${LIMIT + 10}.webp` }, m.token);
    assert.equal(big.status, 413, big.text);
    assert.equal(big.json.code, "photo_too_large");
    assert.match(big.json.message, /200 KB/);
    assert.equal((await User.findById(m.id).lean()).profilePicture, "/storage/1/images/90000.webp", "the old photo stays");

    const viaUser = await H.call("PUT", `/api/v1/user/${m.id}`, { profilePicture: `/storage/1/images/${LIMIT + 10}.webp` }, m.token);
    assert.equal(viaUser.status, 413, viaUser.text);

    const outside = await H.call("PUT", "/api/v1/me", { profilePicture: "https://evil.example/a.png" }, m.token);
    assert.equal(outside.status, 400, outside.text);

    const removed = await H.call("PUT", "/api/v1/me", { profilePicture: null }, m.token);
    assert.equal(removed.json.status, "success", removed.text);
    assert.equal((await User.findById(m.id).lean()).profilePicture, null);
});
