// One person, one account: the checks that stop a second sign-up with the same e-mail or mobile number, or with a
// temporary (disposable) inbox. Same file in the T2O, MFR and MHO backends.
//
//   mailKey(mail)    the e-mail as one person: lower case, "+tag" dropped (name+1@x.com = name@x.com), and for Gmail
//                    the dots too (n.a.me@gmail.com = name@gmail.com, googlemail.com = gmail.com)
//   phoneKey(phone)  the mobile as one number: digits with the country code, the trunk 0 after it dropped
//                    (94 0763077972 = 94 763077972), spaces, "+" and "00" ignored
//   takenBy(...)     which of mail / phone another account already holds. It looks at every brand in the database
//                    (T2O, MFR and MHO share one), not only the brand of the request, and at accounts saved before
//                    these keys existed (their stored e-mail or phone in the usual formats).
//   disposableReason(mail)  why an address can't be used for a new account, or "" when it can
//
// Only new accounts and a change of e-mail or mobile are checked. Members who already have an account keep signing in
// and using it exactly as before, also when an older duplicate exists. If the database can't answer, the check lets
// the sign-up through (the duplicates screen in MADP still shows it later): a sign-up is never lost to this check.
import mongoose from "mongoose";
import { parsePhoneNumberFromString } from "libphonenumber-js";
import { DISPOSABLE_DOMAINS } from "./disposableDomains.js";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const GMAIL = new Set(["gmail.com", "googlemail.com"]);

export const MESSAGES = {
    mail: "This e-mail address is already registered. Please log in, or use Forgot password if you can't remember it.",
    phone: "This mobile number is already registered with another account. Please log in, or contact support if this is your number.",
    disposable: "Please use your regular e-mail address. Temporary or disposable e-mail addresses can't be used to join.",
};

export function mailKey(mail) {
    const m = String(mail ?? "").trim().toLowerCase();
    if (!EMAIL_RE.test(m)) return null;
    const at = m.lastIndexOf("@");
    let local = m.slice(0, at);
    let domain = m.slice(at + 1);
    local = local.split("+")[0];
    if (GMAIL.has(domain)) {
        local = local.replace(/\./g, "");
        domain = "gmail.com";
    }
    return local ? `${local}@${domain}` : null;
}

function parse(phone) {
    let digits = String(phone ?? "").replace(/\D/g, "");
    if (digits.startsWith("00")) digits = digits.slice(2);
    if (digits.length < 6 || digits.length > 16) return { digits: digits || null, p: null };
    const p = parsePhoneNumberFromString(`+${digits}`);
    return { digits, p: p && p.isValid() ? p : null };
}

/** "919876543210" for +91 98765 43210, 0091..., 91 09876543210; the bare digits when the number isn't recognised. */
export function phoneKey(phone) {
    const { digits, p } = parse(phone);
    if (!digits) return null;
    return p ? `${p.countryCallingCode}${p.nationalNumber}` : digits;
}

/** The ways an account saved before phoneKey may hold the same number (with or without "+", with the trunk 0). */
export function phoneVariants(phone) {
    const { digits, p } = parse(phone);
    if (!digits) return [];
    const out = new Set([digits, `+${digits}`]);
    if (p) {
        const cc = String(p.countryCallingCode);
        const nn = String(p.nationalNumber);
        for (const d of [`${cc}${nn}`, `${cc}0${nn}`]) {
            out.add(d);
            out.add(`+${d}`);
        }
    }
    return [...out];
}

/** Domains blocked as well as the built-in list: SIGNUP_BLOCKED_DOMAINS="a.com,b.net" in the server's settings. */
function extraBlocked() {
    return new Set(
        String(process.env.SIGNUP_BLOCKED_DOMAINS || "")
            .split(/[\s,;]+/)
            .map((d) => d.trim().toLowerCase().replace(/^@/, ""))
            .filter(Boolean),
    );
}

/** "disposable" when the address is a temporary inbox (or a subdomain of one), "" otherwise. */
export function disposableReason(mail) {
    const m = String(mail ?? "").trim().toLowerCase();
    const at = m.lastIndexOf("@");
    if (at < 1) return "";
    const domain = m.slice(at + 1);
    const extra = extraBlocked();
    const parts = domain.split(".");
    for (let i = 0; i < parts.length - 1; i++) {
        const d = parts.slice(i).join(".");
        if (DISPOSABLE_DOMAINS.has(d) || extra.has(d)) return "disposable";
    }
    return "";
}

// Other databases to look in as well, for brands whose backend keeps its members in a database of its own:
// SIGNUP_CHECK_MONGODB="<connection string>" in the server's settings (several: separate them with spaces). Each is
// opened once, read only. Not needed when the brands share one database (they all look in it already).
const extraConns = new Map();
function extraCollections() {
    const uris = String(process.env.SIGNUP_CHECK_MONGODB || "").split(/\s+/).filter(Boolean);
    return uris.map((uri) => {
        if (!extraConns.has(uri)) extraConns.set(uri, mongoose.createConnection(uri, { serverSelectionTimeoutMS: 3000, maxPoolSize: 3 }));
        return extraConns.get(uri).collection("User");
    });
}

/**
 * { mail: true } / { phone: true } when another account already holds this e-mail or mobile, in any brand.
 * coll is the users collection (User.collection); exceptId is the member's own id on a change of details; also lists
 * more users collections to look in (default: SIGNUP_CHECK_MONGODB). Fails open: a collection that can't answer is
 * skipped and logged.
 */
export async function takenBy(coll, { mail, phone, exceptId, also } = {}, log = console) {
    const out = {};
    const me = typeof exceptId === "string" && /^[a-f0-9]{24}$/i.test(exceptId) ? new mongoose.Types.ObjectId(exceptId) : exceptId;
    const notMe = me ? { _id: { $ne: me } } : {};
    const filters = {};
    const mk = mail ? mailKey(mail) : null;
    if (mk) {
        const exact = String(mail).trim().toLowerCase();
        // accounts not yet given a mailKey (see fillIdentityKeys) are found by the address as typed, with and
        // without the +tag
        const at = exact.lastIndexOf("@");
        const untagged = `${exact.slice(0, at).split("+")[0]}${exact.slice(at)}`;
        filters.mail = { ...notMe, $or: [{ mailKey: mk }, { mail: { $in: [...new Set([exact, untagged, mk])] } }] };
    }
    const pk = phone ? phoneKey(phone) : null;
    if (pk && pk.length >= 6) filters.phone = { ...notMe, $or: [{ phoneKey: pk }, { phone: { $in: phoneVariants(phone) } }] };
    let others = [];
    try {
        others = also ?? extraCollections();
    } catch (e) {
        log?.error?.("signup duplicate check: other database not opened", e?.message);
    }
    for (const c of [coll, ...others]) {
        for (const field of Object.keys(filters)) {
            if (out[field]) continue;
            try {
                if (await c.findOne(filters[field], { projection: { _id: 1 } })) out[field] = true;
            } catch (e) {
                log?.error?.("signup duplicate check skipped", e?.message);
            }
        }
    }
    return out;
}

/** The first reason this new account or change can't go ahead, as { field, code, message }, or null. */
export async function joinProblem(coll, { mail, phone, exceptId, checkDisposable = true } = {}, log) {
    if (checkDisposable && mail && disposableReason(mail)) return { field: "mail", code: "email_disposable", message: MESSAGES.disposable };
    const t = await takenBy(coll, { mail, phone, exceptId }, log);
    if (t.mail) return { field: "mail", code: "email_in_use", message: MESSAGES.mail };
    if (t.phone) return { field: "phone", code: "phone_in_use", message: MESSAGES.phone };
    return null;
}

/** mailKey / phoneKey to store with an account, so later checks find it however it was typed. */
export function identityKeys({ mail, phone } = {}) {
    return { mailKey: mail ? mailKey(mail) : null, phoneKey: phone ? phoneKey(phone) : null };
}

/**
 * Gives every account saved before these keys existed its mailKey and phoneKey, a batch at a time, so the checks
 * also find a duplicate typed differently from the older account (Gmail dots, +tags on the older account). Writes only
 * these two fields and leaves updatedAt alone, so nothing else changes and MADP's changed-since feed isn't flooded.
 * Safe to run again and from several servers at once. Answers { checked, updated }.
 */
export async function fillIdentityKeys(coll, { batch = 500, log = console } = {}) {
    let checked = 0, updated = 0, lastId = null;
    const missing = { $or: [{ mailKey: { $exists: false } }, { phoneKey: { $exists: false } }] };
    for (;;) {
        const filter = lastId ? { $and: [missing, { _id: { $gt: lastId } }] } : missing;
        const rows = await coll.find(filter, { projection: { mail: 1, phone: 1 } }).sort({ _id: 1 }).limit(batch).toArray();
        if (!rows.length) break;
        lastId = rows[rows.length - 1]._id;
        checked += rows.length;
        const ops = rows.map((r) => ({ updateOne: { filter: { _id: r._id }, update: { $set: { mailKey: mailKey(r.mail), phoneKey: r.phone ? phoneKey(r.phone) : null } } } }));
        const res = await coll.bulkWrite(ops, { ordered: false });
        updated += res.modifiedCount || 0;
    }
    if (updated) log?.info?.(`one-account keys filled for ${updated} accounts`);
    return { checked, updated };
}
