// My Account edits a member makes themselves (Dec 2026):
//   issue #199  name: first, middle and last name, changed ONCE. User.nameChangedAt marks the change; after it the
//               member sees no edit button and the API refuses (409 name_locked). An admin can still correct a name.
//   issue #200  location: country, state, city and ZIP / postal code, with the same rules as the sign-up form
//               (frontend-1 SignupLocation.jsx): the country must be a real one, a state from the country's list is
//               stored by name, the city is required, and the ZIP must match the country's postcode pattern.
import fs from "fs";
import { User } from "../model/index.js";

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
