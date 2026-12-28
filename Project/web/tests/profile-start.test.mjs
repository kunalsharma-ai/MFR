// An unfinished profile opens at its first question without an answer (the "please complete your profile" pop-up leads there).
import test from "node:test";
import assert from "node:assert/strict";
import { firstOpen } from "../src/app/(memberpages)/member/(member pages)/profiles/ps/firstOpen.js";

const pages = [["About you", "gender", "city"], ["Home", "rural", "pets"]];

test("the first missing question in the order of the pages, whatever the order of the list", () => {
  assert.deepEqual(firstOpen(pages, ["pets", "rural"]), { page: 1, name: "rural" });
  assert.deepEqual(firstOpen(pages, [" City "]), { page: 0, name: "city" });
});

test("starts at the beginning when nothing is known, or what is missing is not asked here", () => {
  assert.equal(firstOpen(pages, []), null);
  assert.equal(firstOpen(pages, undefined), null);
  assert.equal(firstOpen(pages, ["About you", "phone"]), null);
  assert.equal(firstOpen(undefined, ["city"]), null);
});
