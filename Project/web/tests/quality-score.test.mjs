// Kunal, 3 Dec 2026: the quality score is one whole number (User.qualityScore on the API's 0-200 scale), the same on
// the header, the Quality page and its hero art, cards, the sidebar and pop-ups. Never a decimal out of 10.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const hub = path.resolve(import.meta.dirname, "../src/app/(memberpages)/member/hub");
const files = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
  const p = path.join(dir, e.name);
  return e.isDirectory() ? files(p) : /\.(jsx?|mjs)$/.test(e.name) ? [p] : [];
});

// qualityFrom, taken from store.js as written, with the two helpers it uses
function loadQualityFrom() {
  const src = fs.readFileSync(path.join(hub, "store.js"), "utf8");
  const helpers = src.match(/const num = .*\n.*const clamp = .*\n/)[0];
  const scale = src.match(/export const QUALITY_SCALE = \d+;/)[0].replace("export ", "");
  const fn = src.match(/export function qualityFrom[\s\S]*?\n}\n/)[0].replace("export ", "");
  return new Function(`${helpers}${scale}\n${fn}\nreturn qualityFrom;`)();
}

test("no member screen shows the quality score as a decimal out of 10", () => {
  for (const f of files(hub)) {
    const src = fs.readFileSync(f, "utf8");
    assert.ok(!/\b(q|quality|show\.q)\??\.ten\b/.test(src), `${path.relative(hub, f)} still reads quality.ten`);
    assert.ok(!/>\/10</.test(src) && !/["'`]\/10["'`]/.test(src), `${path.relative(hub, f)} still shows "/10"`);
  }
});

test("the header and the Quality page read the same whole number", () => {
  const qualityFrom = loadQualityFrom();
  // the case from the screenshot: the category's old 250 scale must not change what the header shows
  const member = { qualityScore: 160, qualityScoreTotal: 250 };
  const before = qualityFrom(member, null); // engagement data not loaded yet
  const after = qualityFrom(member, { score: 160, scale: 200 });
  assert.equal(before.raw, 160);
  assert.equal(after.raw, 160);
  assert.equal(before.pct, after.pct);
  assert.equal(after.pct, 80);
  assert.equal(qualityFrom({ qualityScore: 127.6 }, null).raw, 128);
  assert.equal(qualityFrom({}, { score: 250, scale: 200 }).raw, 200);
  assert.equal(qualityFrom({}, null), null);
});
