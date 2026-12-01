// Issue #157: questions with options must show in the profile form.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const flow = fs.readFileSync(path.resolve(import.meta.dirname, "../src/app/(memberpages)/member/(member pages)/profiles/ps/PsFlow.jsx"), "utf8");

test("#157 an income question is asked even when the member's country is not known yet", () => {
  assert.ok(!/if \(!country\) return null;/.test(flow), "income options were dropped without a country");
  assert.match(flow, /if \(country\) \{ try \{ list = moneyRanges\(list, country\); \}/);
});

test("#157 the form keeps the profile page's name for a question the bank keeps in lower case", () => {
  assert.match(flow, /resp\.data\.find\(\(q\) => q\?\.name === tidy\)/);
  assert.match(flow, /\{ \.\.\.def, name: n \}/);
});
