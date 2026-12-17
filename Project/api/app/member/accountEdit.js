// My Account edits a member makes themselves (Dec 2026):
//   issue #199  name: first, middle and last name, changed ONCE. User.nameChangedAt marks the change; after it the
//               member sees no edit button and the API refuses (409 name_locked). An admin can still correct a name.
//   issue #218  mobile number: changed ONCE, like the name. User.phoneChangedAt locks it (409 phone_locked); the number
//               must be a valid international number and not another account's (it is also a login), and the phone
//               check goes back to unverified.
//   issue #200  location: country, state, city and ZIP / postal code, with the same rules as the sign-up form
//               (frontend-1 SignupLocation.jsx): the country must be a real one, a state from the country's list is
//               stored by name, the city is required, and the ZIP must match the country's postcode pattern.
import fs from "fs";
import { parsePhoneNumberFromString } from "libphonenumber-js";
import { User } from "../model/index.js";
import { takenBy, phoneKey } from "../utils/signupGuard.js";

export class AccountEditError extends Error {
    constructor(code, message, status = 400) {
        super(message);
        this.code = code;
        this.status = status;
        this.expose = true; // utils/expressRoute.js answers with this status and code
    }
}

// ---- name (issue #199) ----
const NAME_OK = /^[\p{L}\p{M}][\p{L}\p{M}' .-]*$/u;
function cleanName(v, label, { required, max = 60 }) {
    const s = String(v ?? "").replace(/\s+/g, " ").trim();
    if (!s) {
        if (required) throw new AccountEditError("bad_name", `${label} is required.`);
        return "";
    }
    if (s.length > max) throw new AccountEditError("bad_name", `${label} can be at most ${max} characters.`);
    if (!NAME_OK.test(s)) throw new AccountEditError("bad_name", `${label} can only use letters, spaces, hyphens and apostrophes.`);
    return s;
}

export async function changeName(userId, origin, body = {}) {
    const user = await User.findOne({ _id: userId, origin }).select("name category nameChangedAt").lean();
    if (!user) throw new AccountEditError("not_found", "Account not found.", 404);
    if (user.nameChangedAt) throw new AccountEditError("name_locked", "Your name can be changed only once, and it has already been changed.", 409);
    const teen = String(user.category || "").includes("minor"); // the last name is optional on the Teen Panel, as at sign-up
    const next = {
        first: cleanName(body.first, "First name", { required: true }),
        middle: cleanName(body.middle, "Middle name", { required: false }),
        last: cleanName(body.last, "Last name", { required: !teen }),
    };
    const cur = user.name || {};
    if (next.first === (cur.first || "") && next.middle === (cur.middle || "") && next.last === (cur.last || "")) {
        throw new AccountEditError("same_name", "This is already your name.");
    }
    const at = new Date();
    // the condition on nameChangedAt makes a second request sent at the same moment fail instead of changing it twice
    const r = await User.updateOne(
        { _id: userId, origin, nameChangedAt: null },
        {
            $set: { "name.first": next.first, "name.middle": next.middle, "name.last": next.last, nameChangedAt: at },
            $push: { nameHistory: { first: cur.first || "", middle: cur.middle || "", last: cur.last || "", changedAt: at } },
        },
        { runValidators: false },
    );
    if (!r.modifiedCount) throw new AccountEditError("name_locked", "Your name can be changed only once, and it has already been changed.", 409);
    return { name: { ...cur, ...next }, nameChangedAt: at };
}

// ---- mobile number (issue #218) ----
// Stored the way sign-up stores it (frontend-1 registerPayload.js): country code + number, digits only.
export function cleanPhone(v) {
    const digits = String(v ?? "").replace(/\D/g, "");
    if (!digits) throw new AccountEditError("bad_phone", "Enter your mobile number with its country code.");
    const p = digits.length >= 6 && digits.length <= 15 ? parsePhoneNumberFromString(`+${digits}`) : null;
    if (!p || !p.isValid()) throw new AccountEditError("bad_phone", "That mobile number doesn't look right. Check the country code and the number.");
    return digits;
}

const PHONE_LOCKED = "Your mobile number can be changed only once, and it has already been changed.";
export async function changePhone(userId, origin, body = {}) {
    const user = await User.findOne({ _id: userId, origin }).select("phone phoneChangedAt category").lean();
    if (!user) throw new AccountEditError("not_found", "Account not found.", 404);
    if (user.phoneChangedAt) throw new AccountEditError("phone_locked", PHONE_LOCKED, 409);
    const phone = cleanPhone(body.phone);
    const cur = String(user.phone || "").replace(/\D/g, "");
    if (phone === cur) throw new AccountEditError("same_phone", "This is already your mobile number.");
    // the number is also a login (POST /user/login with phone), so two accounts can't share it, on this site or
    // another brand, however it was saved (with "+", with the trunk 0). A Teen's optional phone is often a parent's.
    const taken = /minor|teen/i.test(String(user.category || ""))
        ? await User.exists({ _id: { $ne: userId }, origin, phone: { $in: [phone, `+${phone}`] } })
        : (await takenBy(User.collection, { phone, exceptId: user._id })).phone;
    if (taken) throw new AccountEditError("phone_taken", "This mobile number is already used by another account.", 409);
    const at = new Date();
    const r = await User.updateOne(
        { _id: userId, origin, phoneChangedAt: null },
        {
            $set: { phone, phoneKey: phoneKey(phone), phoneChangedAt: at, "isVerified.phone": "unverified" },
            $push: { phoneHistory: { phone: cur, changedAt: at } },
        },
        { runValidators: false },
    );
    if (!r.modifiedCount) throw new AccountEditError("phone_locked", PHONE_LOCKED, 409);
    return { phone, phoneChangedAt: at };
}

// ---- location (issue #200) ----
const worldFile = [new URL("../dataBank/theworld.json", import.meta.url), "/src/app/dataBank/theworld.json"].find((f) => fs.existsSync(f));
let world = null;
const getWorld = () => (world ||= JSON.parse(fs.readFileSync(worldFile, "utf-8")));
const zipOk = (pattern, value) => {
    if (!pattern || !value) return true;
    try { return new RegExp(`^(?:${pattern})$`, "i").test(String(value).trim()); } catch { return true; }
};
const text = (v, max) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);

export function checkLocation(body = {}) {
    const iso = String(body.country || "").trim().toUpperCase();
    const cn = iso.length === 2 ? getWorld()[iso] : null;
    if (!cn) throw new AccountEditError("bad_country", "Choose your country.");
    const states = Object.values(cn.states || {});
    let state = text(body.state, 80);
    const code = String(body.stateCode || "").trim().toUpperCase();
    if (code) {
        const st = states.find((s) => String(s.code).toUpperCase() === code);
        if (!st) throw new AccountEditError("bad_state", "Choose your state, province or region.");
        state = st.name;
    }
    if (states.length && !state) throw new AccountEditError("bad_state", "Choose your state, province or region.");
    const city = text(body.city, 80);
    if (!city) throw new AccountEditError("bad_city", "Enter your town or city.");
    const zipcode = body.noZip ? "" : text(body.zipcode, 12);
    if (cn.zipFormat && !body.noZip && !zipcode) throw new AccountEditError("bad_zip", "Enter your ZIP or postal code.");
    if (zipcode && !zipOk(cn.zipFormat, zipcode)) throw new AccountEditError("bad_zip", "That postal code doesn't look right.");
    return { country: iso.toLowerCase(), state, city, zipcode };
}

export async function changeLocation(userId, origin, body = {}) {
    const next = checkLocation(body);
    const user = await User.findOne({ _id: userId, origin }).select("address").lean();
    if (!user) throw new AccountEditError("not_found", "Account not found.", 404);
    const list = Array.isArray(user.address) ? user.address : [];
    const first = list[0] || { tag: "home" };
    // only the home address (address[0]) changes; street, house and GPS of an older record are kept as they were
    const home = { ...first, tag: first.tag || "home", country: next.country, state: next.state.toLowerCase(), city: next.city.toLowerCase(), zipcode: next.zipcode.toLowerCase() };
    if (!next.state) delete home.state;
    if (!next.zipcode) delete home.zipcode;
    await User.updateOne({ _id: userId, origin }, { $set: { address: [home, ...list.slice(1)] } }, { runValidators: false });
    return { address: [home, ...list.slice(1)] };
}
