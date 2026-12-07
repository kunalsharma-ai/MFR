// Kunal, 7 Dec 2026: the same read sent by several parts of a member page at once (points, profile list, rewards) is
// sent once, and the member is not read again on every page change.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const src = path.resolve(import.meta.dirname, "../src");
// util/api.js is loaded by the Next build as ESM; copy it as .mjs so node can import it here
const tmp = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "mfr-api-")), "api.mjs");
// api.js imports ./teenWord.js (issue #192): copy it next to it as .mjs too
fs.writeFileSync(tmp, fs.readFileSync(path.join(src, "util/api.js"), "utf8").replace('"./teenWord.js"', '"./teenWord.mjs"'));
fs.copyFileSync(path.join(src, "util/teenWord.js"), path.join(path.dirname(tmp), "teenWord.mjs"));

let calls = [];
globalThis.window = globalThis;
globalThis.document = { dispatchEvent() {} };
globalThis.CustomEvent = class { constructor(t, o) { this.type = t; this.detail = o?.detail; } };
globalThis.fetch = async (url, init) => {
  calls.push(`${init.method} ${url} ${init.body || ""}`);
  await new Promise((r) => setTimeout(r, 20));
  return { ok: true, json: async () => ({ status: "success", data: { points: 10, list: [1, 2] } }) };
};
const { api, forgetReads } = await import(tmp);

test("the same read at the same moment is sent once, and each caller gets its own copy", async () => {
  calls = []; forgetReads();
  const [a, b, c] = await Promise.all([api.get("/api/v1/me/points"), api.get("/api/v1/me/points"), api.get("/api/v1/me/points")]);
  assert.equal(calls.length, 1);
  a.data.list.push(3);
  assert.deepEqual(b.data.list, [1, 2], "one screen changing its copy does not change another's");
  assert.deepEqual(c.data.list, [1, 2]);
});

test("read-only POSTs are shared; a POST with other fields is always sent", async () => {
  calls = []; forgetReads();
  await Promise.all([api.post("/api/v1/profile", { category: "b2c" }), api.post("/api/v1/profile", { category: "b2c" })]);
  await Promise.all([api.post("/api/v1/rewards", { user: "u1" }), api.post("/api/v1/rewards", { user: "u1" })]);
  await Promise.all([api.post("/api/v1/me", { questions: ["interests"] }), api.post("/api/v1/me", { questions: ["interests"] })]);
  assert.equal(calls.length, 3);
  calls = [];
  await Promise.all([api.post("/api/v1/me", { firstName: "A" }), api.post("/api/v1/me", { firstName: "A" })]);
  await Promise.all([api.post("/api/v1/profile", { category: "b2c", status: 1 }), api.post("/api/v1/profile", { category: "b2c", status: 1 })]);
  assert.equal(calls.length, 4, "anything that may write goes to the server every time");
});

test("a save forgets kept answers, so a read after it goes to the server", async () => {
  calls = []; forgetReads();
  await api.get("/api/v1/me/points");
  await api.get("/api/v1/me/points"); // within the share window: kept answer
  assert.equal(calls.length, 1);
  await api.patch("/api/v1/me/answer", { x: 1 });
  await api.get("/api/v1/me/points");
  assert.equal(calls.filter((c) => c.startsWith("GET")).length, 2);
});

test("bumpRewards forgets kept answers", () => {
  const s = fs.readFileSync(path.join(src, "hooks/useRewardsRefresh.js"), "utf8");
  assert.match(s, /export function bumpRewards\(\) \{[\s\S]*?forgetReads\(\)[\s\S]*?tick \+= 1/);
});

test("the member is read once and only checked again on a page change", () => {
  const s = fs.readFileSync(path.join(src, "Context/member.js"), "utf8");
  assert.match(s, /LOAD_FRESH_MS/);
  assert.match(s, /last\.reload === reload && Date\.now\(\) - last\.at < LOAD_FRESH_MS/);
});
