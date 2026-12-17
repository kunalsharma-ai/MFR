// One person, one account (app/utils/signupGuard.js): e-mail and mobile keys, temporary inboxes, and the duplicate
// check against accounts saved before and after the keys existed, in every brand. Runs without a database.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mailKey, phoneKey, phoneVariants, disposableReason, takenBy, joinProblem, identityKeys, MESSAGES } from "../app/utils/signupGuard.js";

test("mailKey: one person however the e-mail is typed", () => {
    assert.equal(mailKey(" Name@Gmail.com "), "name@gmail.com");
    assert.equal(mailKey("name+1@gmail.com"), "name@gmail.com");
    assert.equal(mailKey("n.a.m.e+business@googlemail.com"), "name@gmail.com");
    assert.equal(mailKey("first.last+t2o@company.co.in"), "first.last@company.co.in"); // dots matter outside Gmail
    assert.equal(mailKey("not-an-email"), null);
    assert.equal(mailKey("+tag@gmail.com"), null);
    assert.equal(mailKey(""), null);
});

test("phoneKey: one number with the country code, trunk 0 and formatting ignored", () => {
    const k = "94763077972";
    for (const v of ["940763077972", "94763077972", "+94 076 307 7972", "+94763077972", "0094763077972"]) assert.equal(phoneKey(v), k, v);
    assert.equal(phoneKey("+91 98765 43210"), "919876543210");
    assert.equal(phoneKey("9109876543210"), "919876543210");
    assert.equal(phoneKey("12345"), "12345"); // too short to be a number: kept as digits, never matched (see takenBy)
    assert.equal(phoneKey(""), null);
    assert.deepEqual(new Set(phoneVariants("94763077972")), new Set(["94763077972", "+94763077972", "940763077972", "+940763077972"]));
});

test("temporary inboxes are refused, ordinary and work addresses are not", () => {
    assert.equal(disposableReason("x@mailinator.com"), "disposable");
    assert.equal(disposableReason("x@YOPMAIL.com"), "disposable");
    assert.equal(disposableReason("x@sub.mailinator.com"), "disposable");
    for (const ok of ["x@gmail.com", "x@yahoo.co.in", "x@outlook.com", "x@rediffmail.com", "x@frequentresearch.com", "x@icloud.com"])
        assert.equal(disposableReason(ok), "", ok);
    process.env.SIGNUP_BLOCKED_DOMAINS = "Fake-Corp.example, @burner.test";
    assert.equal(disposableReason("x@fake-corp.example"), "disposable");
    assert.equal(disposableReason("x@burner.test"), "disposable");
    delete process.env.SIGNUP_BLOCKED_DOMAINS;
    assert.equal(disposableReason("x@burner.test"), "");
});

// a tiny stand-in for User.collection: findOne with _id $ne and an $or of { field: value } / { field: { $in } }
function fakeUsers(rows) {
    const match = (row, cond) =>
        Object.entries(cond).every(([k, v]) => (v && typeof v === "object" && "$in" in v ? v.$in.includes(row[k]) : row[k] === v));
    return {
        calls: 0,
        async findOne(filter) {
            this.calls++;
            return rows.find((r) => (!filter._id || r._id !== filter._id.$ne) && filter.$or.some((c) => match(r, c))) || null;
        },
    };
}

const users = fakeUsers([
    // saved before the keys existed: e-mail as typed (lower case), phone with the trunk 0 and no "+"
    { _id: "a", origin: "t2o", mail: "name@gmail.com", phone: "940763077972" },
    // saved with keys, another brand
    { _id: "b", origin: "mfr", mail: "first.last+old@company.in", mailKey: "first.last@company.in", phone: "+919876543210", phoneKey: "919876543210" },
]);

test("a second account with the same e-mail is found in any brand, +tags and Gmail dots included", async () => {
    assert.deepEqual(await takenBy(users, { mail: "name+1@gmail.com" }), { mail: true }); // the example: T2O consumer, then +1 as professional
    assert.deepEqual(await takenBy(users, { mail: "N.A.M.E@gmail.com" }), { mail: true });
    assert.deepEqual(await takenBy(users, { mail: "first.last@company.in" }), { mail: true }); // held on MFR
    assert.deepEqual(await takenBy(users, { mail: "first.last+mho@company.in" }), { mail: true });
    assert.deepEqual(await takenBy(users, { mail: "someone.else@gmail.com" }), {});
});

test("a second account with the same mobile is found however it was stored", async () => {
    assert.deepEqual(await takenBy(users, { phone: "94763077972" }), { phone: true }); // the 94 + 0 case
    assert.deepEqual(await takenBy(users, { phone: "+94 76 307 7972" }), { phone: true });
    assert.deepEqual(await takenBy(users, { phone: "91 98765 43210" }), { phone: true });
    assert.deepEqual(await takenBy(users, { phone: "919812345678" }), {});
    assert.deepEqual(await takenBy(users, { phone: "123" }), {}); // too short: never matched
});

test("a member changing their own details doesn't collide with themselves", async () => {
    assert.deepEqual(await takenBy(users, { mail: "name+x@gmail.com", phone: "940763077972", exceptId: "a" }), {});
    assert.deepEqual(await takenBy(users, { phone: "919876543210", exceptId: "a" }), { phone: true });
});

test("joinProblem: temporary inbox first, then e-mail, then phone; nothing when free", async () => {
    assert.equal((await joinProblem(users, { mail: "x@yopmail.com" })).code, "email_disposable");
    assert.deepEqual(await joinProblem(users, { mail: "name+9@gmail.com", phone: "919876543210" }), { field: "mail", code: "email_in_use", message: MESSAGES.mail });
    assert.equal((await joinProblem(users, { mail: "new@gmail.com", phone: "919876543210" })).code, "phone_in_use");
    assert.equal(await joinProblem(users, { mail: "new@gmail.com", phone: "919812345678" }), null);
    // an existing member keeping a temporary inbox they already have is not refused when the caller says so
    assert.equal(await joinProblem(users, { mail: "x@yopmail.com", checkDisposable: false }), null);
});

test("a database that can't answer never blocks a sign-up", async () => {
    const broken = { async findOne() { throw new Error("down"); } };
    const logged = [];
    assert.equal(await joinProblem(broken, { mail: "a@gmail.com", phone: "919812345678" }, { error: (...a) => logged.push(a) }), null);
    assert.equal(logged.length, 2); // the e-mail and the phone lookup, each logged
});

test("identityKeys: what is stored with an account", () => {
    assert.deepEqual(identityKeys({ mail: "N.ame+2@gmail.com", phone: "+94 0763077972" }), { mailKey: "name@gmail.com", phoneKey: "94763077972" });
    assert.deepEqual(identityKeys({ mail: "a@b.co" }), { mailKey: "a@b.co", phoneKey: null });
});

test("the report script counts groups only, in one brand and across brands, and leaves staff out", async () => {
    const { report } = await import("../scripts/one-account-report.js");
    const r = report([
        { origin: "t2o", mail: "a@gmail.com", phone: "919812300001" },
        { origin: "t2o", mail: "a+1@gmail.com", phone: "919812300002" },
        { origin: "mfr", mail: "b@x.example", phone: "9109812300002" },
        { origin: "mho", mail: "c@yopmail.com" },
        { origin: "mho", mail: "a@gmail.com", role: "admin" },
    ]);
    assert.equal(r.total, 4);
    assert.deepEqual(r.sameEmail, { groups: 1, extraAccounts: 1, sameBrandOnly: 1, acrossBrands: 0 });
    assert.deepEqual(r.sameMobile, { groups: 1, extraAccounts: 1, sameBrandOnly: 0, acrossBrands: 1 });
    assert.deepEqual(r.brands.mho, { accounts: 1, disposable: 1 });
    assert.ok(!JSON.stringify(r).includes("@"), "no e-mail is ever printed");
});

test("other databases (SIGNUP_CHECK_MONGODB) are looked in too, and one that can't answer is skipped", async () => {
    const mho = fakeUsers([{ _id: "c", origin: "mho", mail: "asha@gmail.com", phoneKey: "919900000000" }]);
    const broken = { async findOne() { throw new Error("down"); } };
    assert.deepEqual(await takenBy(users, { mail: "asha+1@gmail.com", phone: "+91 99000 00000", also: [broken, mho] }, { error() {} }), { mail: true, phone: true });
    assert.deepEqual(await takenBy(users, { mail: "asha@gmail.com" }), {});
});
