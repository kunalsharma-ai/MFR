// Issue #154: a completed profile or survey is settled by the API when it is saved (points + Quality Score), and every
// screen only reads the result. The member pages must not pay or settle a completion a second time from the browser.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "../src/app/(memberpages)");
const read = (p) => fs.readFileSync(path.join(root, p), "utf8");

test("#154 the Profiles page no longer pays profiles or settles the Quality Score from the browser", () => {
  const src = read("member/(member pages)/profiles/page.jsx");
  assert.ok(!/creditProfileRewards\s*\(/.test(src), "PUT /api/v1/rewards from the Profiles page");
  assert.ok(!/creditQualityScore\s*\(/.test(src), "POST /me/quality/settle from the Profiles page");
});

test("#154 the survey pages read the settled result instead of settling again", () => {
  for (const p of ["survey/page.jsx", "survey/status/page.jsx"]) assert.ok(!/syncSurveyRewards\s*\(/.test(read(p)), p);
});

test("#154 a profile save refreshes every points screen, and survey history follows the refresh", () => {
  const flow = read("member/(member pages)/profiles/ps/PsFlow.jsx");
  assert.match(flow, /bumpRewards\(\)/);
  assert.match(flow, /queryKey: \["ps-points"\]/);
  const history = read("member/hub/history.jsx");
  assert.match(history, /useRewardsTick\(\)/);
  assert.match(history, /\[user, rangeKey, reload, tick\]/);
});
