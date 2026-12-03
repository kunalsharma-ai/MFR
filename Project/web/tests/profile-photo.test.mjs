// Profile photo crop + size limit (Dec 2026): the photo studio crops the picked photo and shrinks it until it is at
// most 150 KB (the API refuses anything over 200 KB). The helpers are pure, so they are tested here directly.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const hub = path.resolve(import.meta.dirname, "../src/app/(memberpages)/member/hub");
const P = await import(path.join(hub, "photo.js"));

test("the rule is 200 KB and the browser aims lower", () => {
  assert.equal(P.PHOTO_MAX_BYTES, 200 * 1024);
  assert.ok(P.PHOTO_TARGET_BYTES < P.PHOTO_MAX_BYTES);
});

test("at zoom 1 the photo covers the square and can only slide along its long side", () => {
  const g = { w: 2000, h: 1000, view: 300, zoom: 1 };
  assert.deepEqual(P.clampOffset({ ...g, x: 999, y: 999 }), { x: 150, y: 0 });
  assert.deepEqual(P.clampOffset({ ...g, x: -999, y: -5 }), { x: -150, y: 0 });
  const r = P.cropRect({ ...g, x: 0, y: 0 });
  assert.deepEqual(r, { sx: 500, sy: 0, side: 1000 });
  // slid fully right: the left edge of the photo shows
  assert.deepEqual(P.cropRect({ ...g, x: 150, y: 0 }), { sx: 0, sy: 0, side: 1000 });
});

test("zooming in crops a smaller square around the same centre and never leaves the photo", () => {
  const g = { w: 1200, h: 1600, view: 300 };
  const z = P.zoomTo({ ...g, zoom: 1, x: 0, y: 40 }, 2);
  assert.equal(z.zoom, 2);
  assert.equal(z.y, 80);
  const r = P.cropRect({ ...g, ...z });
  assert.equal(r.side, 600);
  assert.ok(r.sx >= 0 && r.sy >= 0 && r.sx + r.side <= 1200 && r.sy + r.side <= 1600);
  assert.equal(P.zoomTo({ ...g, zoom: 1, x: 0, y: 0 }, 99).zoom, P.ZOOM_MAX);
  assert.equal(P.zoomTo({ ...g, zoom: 2, x: 0, y: 0 }, 0.1).zoom, P.ZOOM_MIN);
});

test("shrinkToLimit steps down quality, then size, until the file fits", async () => {
  const tries = [];
  // a fake encoder: bytes grow with size² and quality
  const enc = async (size, q) => { tries.push([size, q]); return { size: Math.round(size * size * q * 1.2) }; };
  const b = await P.shrinkToLimit(enc, { limit: 150 * 1024 });
  assert.ok(b.size <= 150 * 1024);
  assert.deepEqual(tries[0], [512, P.QUALITIES[0]]);
  assert.ok(await P.shrinkToLimit(async () => ({ size: 10 ** 9 }), { limit: 1000 }) === null, "never fits: null");
  assert.equal(await P.shrinkToLimit(async () => null, {}), null, "encoder failed: null");
});

test("the studio crops before upload and checks the limit", () => {
  const src = fs.readFileSync(path.join(hub, "account.jsx"), "utf8");
  assert.match(src, /<PhotoCropper/);
  assert.match(src, /file\.size > PHOTO_MAX_BYTES/);
  const crop = fs.readFileSync(path.join(hub, "photo-cropper.jsx"), "utf8");
  assert.match(crop, /image\/webp/);
  assert.match(crop, /shrinkToLimit\(/);
});
