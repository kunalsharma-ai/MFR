// Issue #192: members see "Teen", never "Minor"; stored values stay as they are.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const src = path.resolve(import.meta.dirname, "../src");
const tmp = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "mfr-teen-")), "teenWord.mjs");
fs.copyFileSync(path.join(src, "util/teenWord.js"), tmp);
const { teenWord, teenNames, segmentLabel } = await import(tmp);

test("the word Minor becomes Teen, keeping its case", () => {
  assert.equal(teenWord("Minor Basic Profile"), "Teen Basic Profile");
  assert.equal(teenWord("MINOR LIFESTYLE"), "TEEN LIFESTYLE");
  assert.equal(teenWord("Surveys for minors"), "Surveys for teens");
  assert.equal(teenWord("Minority groups"), "Minority groups");
  assert.equal(teenWord("Gaming"), "Gaming");
});

test("profile and survey list names change; slugs and categories do not", () => {
  const r = teenNames("/api/v1/profile", { status: "success", data: [{ name: "Minor Basic", slug: "minor-basic", category: ["b2c-minor"] }] });
  assert.deepEqual(r.data[0], { name: "Teen Basic", slug: "minor-basic", category: ["b2c-minor"] });
  const other = { status: "success", data: [{ name: "Minor Basic" }] };
  assert.equal(teenNames("/api/v1/question", other), other, "other answers are left alone");
  assert.equal(segmentLabel("b2c-minor"), "Teen");
  assert.equal(segmentLabel("b2c"), "b2c");
});
