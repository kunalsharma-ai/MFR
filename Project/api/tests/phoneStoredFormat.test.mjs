// A phone changed from MADP (admin.members.contact) is kept the way sign-up keeps it: country code and number as digits,
// no "+". The User model's validator and the panel screens put the "+" in front themselves, so a stored "+" showed as
// "++91..." in the admin list and failed "is not a valid phone number" on the member's next save. No database needed.
import { test } from "node:test";
import assert from "node:assert/strict";

process.env.JWT_SECRET ||= "test-secret-for-the-madp-admin-api-0123456789";
const { normalPhone, storedPhone } = await import("../app/admin/members.js");
const { User } = await import("../app/model/index.js");

const phoneError = (phone) => new User({ phone }).validateSync(["phone"])?.errors?.phone?.message || null;

test("an admin's entry is kept as country code and number, without +", () => {
    for (const typed of ["+91 89253 18865", "+918925318865", "918925318865", "+91-89253-18865"])
        assert.equal(storedPhone(normalPhone(typed)), "918925318865", typed);
    assert.equal(storedPhone(normalPhone("+1 (415) 555-2671")), "14155552671");
    assert.equal(storedPhone(""), "");
});

test("the User model accepts the stored form and still refuses a stored +", () => {
    assert.equal(phoneError(storedPhone(normalPhone("+91 89253 18865"))), null);
    // what an earlier build saved: the validator reads it as ++91... (the bug this fixes)
    assert.match(phoneError("+918925318865") || "", /is not a valid phone number/);
});
