// One person, one account (Dec 2026): Consumer/Professional and Teen sign-up, "is this e-mail registered?", the
// e-mail check and the one-time mobile change refuse an e-mail or mobile any account in any brand already holds
// (+tags, Gmail dots, trunk 0 included) and temporary inboxes. Members who already have an account carry on as before.
//   node --test --test-force-exit tests/signup.oneaccount.test.mjs   (MongoDB on 127.0.0.1:27017)
import test from "node:test";
import assert from "node:assert/strict";
import { start, Models } from "./helpers/harness.mjs";
import { MESSAGES, fillIdentityKeys } from "../app/utils/signupGuard.js";

const H = await start("mfr_one_account_test");
const { User } = Models;
test.after(() => H.stop());

const T2O = "www.turn2opinion.com";
const raw = (doc) => User.collection.insertOne({ category: "b2c", isActive: true, isDeleted: false, dob: new Date("1990-01-01"), name: { first: "X" }, ...doc });
// saved before the keys existed, on another brand: phone with the trunk 0 and no "+"
await raw({ origin: T2O, mail: "mina.k@gmail.com", phone: "940763077972" });
await raw({ origin: H.ORIGIN, mail: "ravi@company.example", phone: "+919876543210" });

const iso = (yearsAgo) => { const d = new Date(); d.setUTCFullYear(d.getUTCFullYear() - yearsAgo); return d.toISOString().slice(0, 10); };
const signUp = (over) => H.call("PUT", "/api/v1/user", {
    category: "b2b", name: { first: "Asha", last: "Rao" }, gender: "Female", dob: "1990-03-03", timezone: "Asia/Kolkata",
    address: [{ tag: "home", country: "in" }], ...over,
});

test("a second Consumer/Professional sign-up with the same e-mail or mobile is refused, in this brand or another", async () => {
    assert.equal((await signUp({ mail: "mina.k+1@gmail.com", phone: "919812300001" })).json.message, MESSAGES.mail); // T2O member, +1
    assert.equal((await signUp({ mail: "ravi+pro@company.example", phone: "919812300002" })).json.message, MESSAGES.mail);
    assert.equal((await signUp({ mail: "new.one@gmail.com", phone: "94763077972" })).json.message, MESSAGES.phone); // 94 + 0
    assert.equal((await signUp({ mail: "x@yopmail.com", phone: "919812300003" })).json.message, MESSAGES.disposable);
    await fillIdentityKeys(User.collection);
    assert.equal((await signUp({ mail: "MinaK@googlemail.com", phone: "919812300004" })).json.message, MESSAGES.mail); // Gmail dots
    assert.equal(await User.countDocuments({}), 2, "no account was made");
    const ok = await signUp({ mail: `fresh.${Date.now()}@example.com`, phone: "919812300005" });
    assert.equal(ok.json.status, "success", JSON.stringify(ok.json));
    const u = await User.findById(ok.json.data.user).select("+mailKey +phoneKey").lean();
    assert.deepEqual([typeof u.mailKey, u.phoneKey], ["string", "919812300005"]);
});

test("the sign-up form's checks answer for every brand; the e-mail check route exists", async () => {
    assert.equal((await H.call("POST", "/api/v1/user/check", { mail: "mina.k+7@gmail.com" })).json.data, 1);
    assert.equal((await H.call("POST", "/api/v1/user/check", { phone: "+94 76 307 7972" })).json.data, 1);
    assert.equal((await H.call("POST", "/api/v1/user/check", { mail: "nobody.here@gmail.com" })).json.data, 0);
    const v = await H.call("POST", "/api/v1/validator/email", { email: "a@mailinator.com" });
    assert.deepEqual([v.status, v.json.valid, v.json.reason], [200, false, "disposable"]);
});

test("a Teen sign-up can't reuse another account's e-mail; the Teen's own phone is not compared", async () => {
    const { TEEN_CONSENT } = await import("../app/teen/content.js");
    const accepted = Object.fromEntries(TEEN_CONSENT.items.map((s) => [s.id, true]));
    const body = (email) => ({
        idempotencyKey: `key-${Math.random().toString(36).slice(2)}-${Date.now()}`, timezone: "Asia/Kolkata", language: "en",
        teen: { firstName: "Aarav", middleName: "", lastName: "Sharma", dob: iso(15), email, phone: { country: "IN", number: "9876543210" }, gender: "Male", location: { country: "IN", stateCode: "DL", city: "New Delhi", zip: "110085" } },
        guardian: { relation: "mother", firstName: "Priya", lastName: "Sharma", dob: "1984-06-12", email: "priya.parent@example.com" },
        consent: { version: TEEN_CONSENT.version, accepted },
    });
    const taken = await H.call("POST", "/api/v1/teen/register", body("mina.k+teen@gmail.com"));
    assert.deepEqual([taken.status, taken.json.code], [409, "email_taken"]);
    const temp = await H.call("POST", "/api/v1/teen/register", body("kid@yopmail.com"));
    assert.deepEqual([temp.status, temp.json.fields?.email], [422, "email"]);
});

test("a member's one-time mobile change can't take another brand's number; the change is not used up", async () => {
    const m = await H.member();
    const r = await H.call("PATCH", "/api/v1/me/phone", { phone: "+94 76 307 7972" }, m.token);
    assert.equal(r.json.status, "error");
    assert.match(r.json.message, /already used by another account/);
    assert.equal((await User.findById(m.id).lean()).phoneChangedAt ?? null, null);
    const ok = await H.call("PATCH", "/api/v1/me/phone", { phone: "+91 98111 00000" }, m.token);
    assert.equal(ok.json.status, "success", JSON.stringify(ok.json));
    assert.equal((await User.findById(m.id).select("+phoneKey").lean()).phoneKey, "919811100000");
});
