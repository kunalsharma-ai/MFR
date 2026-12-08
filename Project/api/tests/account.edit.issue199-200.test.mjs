// Issues #196, #199, #200, #218: middle name in /me; My Account name change (once), location change, mobile number change (once)
//   node --test --test-force-exit tests/account.edit.issue199-200.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { start, Models } from "./helpers/harness.mjs";

const H = await start("mfr_account_edit");
test.after(() => H.stop());
const { User } = Models;

test("#196 GET /me sends middlename next to firstname and lastname", async () => {
    const m = await H.member({ extra: {} });
    await User.updateOne({ _id: m.id }, { $set: { "name.middle": "Kumar" } });
    const r = await H.call("GET", "/api/v1/me", null, m.token);
    assert.equal(r.json.status, "success", r.text);
    assert.equal(r.json.data.middlename, "Kumar");
    const none = await H.member();
    const r2 = await H.call("GET", "/api/v1/me", null, none.token);
    assert.equal(r2.json.data.middlename, "");
});

test("#199 a member changes their name once; the second change is refused", async () => {
    const m = await H.member();
    const bad = await H.call("PATCH", "/api/v1/me/name", { first: "", last: "X" }, m.token);
    assert.equal(bad.status, 400, bad.text);
    assert.equal(bad.json.code, "bad_name");
    const bad2 = await H.call("PATCH", "/api/v1/me/name", { first: "R0b<script>", last: "X" }, m.token);
    assert.equal(bad2.json.code, "bad_name");

    const ok = await H.call("PATCH", "/api/v1/me/name", { first: " Asha ", middle: "Rani", last: "D'Souza-Lal" }, m.token);
    assert.equal(ok.json.status, "success", ok.text);
    const me = await H.call("GET", "/api/v1/me", null, m.token);
    assert.equal(me.json.data.firstname, "Asha");
    assert.equal(me.json.data.middlename, "Rani");
    assert.equal(me.json.data.lastname, "D'Souza-Lal");
    assert.ok(me.json.data.nameChangedAt, "the member area hides the edit button once this is set");
    const u = await User.findById(m.id).select("+nameHistory").lean();
    assert.equal(u.nameHistory.length, 1);
    assert.equal(u.nameHistory[0].first.startsWith("Member"), true);

    const again = await H.call("PATCH", "/api/v1/me/name", { first: "Other", last: "Name" }, m.token);
    assert.equal(again.status, 409, again.text);
    assert.equal(again.json.code, "name_locked");
    const still = await User.findById(m.id).lean();
    assert.equal(still.name.first, "Asha");
});

test("#199 signed out is refused", async () => {
    const r = await H.call("PATCH", "/api/v1/me/name", { first: "A", last: "B" }, null);
    assert.equal(r.status, 401);
});

test("#200 location follows the sign-up rules", async () => {
    const m = await H.member({ extra: { address: [{ tag: "home", country: "in", state: "delhi", city: "new delhi", zipcode: "110085", street: "x road" }] } });
    const noCountry = await H.call("PATCH", "/api/v1/me/location", { country: "ZZ", city: "A" }, m.token);
    assert.equal(noCountry.json.code, "bad_country", noCountry.text);
    const noCity = await H.call("PATCH", "/api/v1/me/location", { country: "IN", stateCode: "MH", city: " " , zipcode: "400001" }, m.token);
    assert.equal(noCity.json.code, "bad_city");
    const badZip = await H.call("PATCH", "/api/v1/me/location", { country: "IN", stateCode: "MH", city: "Mumbai", zipcode: "40" }, m.token);
    assert.equal(badZip.json.code, "bad_zip");
    const badState = await H.call("PATCH", "/api/v1/me/location", { country: "IN", stateCode: "QQ", city: "Mumbai", zipcode: "400001" }, m.token);
    assert.equal(badState.json.code, "bad_state");

    const ok = await H.call("PATCH", "/api/v1/me/location", { country: "IN", stateCode: "MH", city: "Mumbai", zipcode: "400001" }, m.token);
    assert.equal(ok.json.status, "success", ok.text);
    const u = await User.findById(m.id).lean();
    assert.equal(u.address.length, 1);
    assert.equal(u.address[0].country, "in");
    assert.equal(u.address[0].state, "maharashtra");
    assert.equal(u.address[0].city, "mumbai");
    assert.equal(u.address[0].zipcode, "400001");
    assert.equal(u.address[0].street, "x road", "other address fields are kept");

    // a country with no postcode pattern may leave it out
    const noZip = await H.call("PATCH", "/api/v1/me/location", { country: "IN", stateCode: "DL", city: "New Delhi", noZip: true }, m.token);
    assert.equal(noZip.json.status, "success", noZip.text);
    const u2 = await User.findById(m.id).lean();
    assert.equal(u2.address[0].zipcode, undefined);
});


test("#218 a member changes their mobile number once; checks, uniqueness and the lock", async () => {
    const m = await H.member({ extra: { phone: "919811122233", isVerified: { phone: "verified" } } });
    const bad = await H.call("PATCH", "/api/v1/me/phone", { phone: "12" }, m.token);
    assert.equal(bad.status, 400, bad.text);
    assert.equal(bad.json.code, "bad_phone");
    const same = await H.call("PATCH", "/api/v1/me/phone", { phone: "+91 98111 22233" }, m.token);
    assert.equal(same.json.code, "same_phone", same.text);
    const other = await H.member({ extra: { phone: "919822233344" } });
    const taken = await H.call("PATCH", "/api/v1/me/phone", { phone: "+91 98222 33344" }, m.token);
    assert.equal(taken.status, 409, taken.text);
    assert.equal(taken.json.code, "phone_taken");
    assert.ok(other.id);

    const ok = await H.call("PATCH", "/api/v1/me/phone", { phone: "+91 98333-44455" }, m.token);
    assert.equal(ok.json.status, "success", ok.text);
    assert.equal(ok.json.data.phone, "919833344455");
    const me = await H.call("GET", "/api/v1/me", null, m.token);
    assert.equal(me.json.data.phone, "919833344455");
    assert.ok(me.json.data.phoneChangedAt, "the member area shows a lock instead of the edit button once this is set");
    const u = await User.findById(m.id).select("+phoneHistory").lean();
    assert.equal(u.phoneHistory.length, 1);
    assert.equal(u.phoneHistory[0].phone, "919811122233");
    assert.equal(u.isVerified.phone, "unverified", "a new number has not been checked yet");

    const again = await H.call("PATCH", "/api/v1/me/phone", { phone: "+44 7700 900123" }, m.token);
    assert.equal(again.status, 409, again.text);
    assert.equal(again.json.code, "phone_locked");
    assert.equal((await User.findById(m.id).lean()).phone, "919833344455");
});

test("#218 a member with no number can add one (once); signed out is refused", async () => {
    const m = await H.member();
    const ok = await H.call("PATCH", "/api/v1/me/phone", { phone: "+44 7911 123456" }, m.token);
    assert.equal(ok.json.status, "success", ok.text);
    assert.equal(ok.json.data.phone, "447911123456");
    const r = await H.call("PATCH", "/api/v1/me/phone", { phone: "+44 7911 123457" }, null);
    assert.equal(r.status, 401);
});
