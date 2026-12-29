// Special-event themes of the member dashboards (MADP Panel API Contract 1.19.0, admin.event_themes; asked for by Kunal
// on 28 Dec 2026). MADP owns the calendar: it works out the dates and sends the next months here whenever they change.
// This side keeps them, gives a member's dashboard the days of the member's own country, and remembers what the member
// chose to see. The dashboard itself switches a theme on and off on the member's own date, so nothing runs here daily,
// and a panel that MADP can't reach for a while still has the right days.
//   - No member data goes to MADP except how many members chose which setting.
//   - Only the country and the type of dashboard decide what is shown, never an answer or a health detail.
// The same file is used by the T2O, MFR and MHO backends.
import { EventThemes, EventThemePref } from "../model/index.js";
import { AdminError } from "../admin/http.js";

const DAY = 24 * 60 * 60 * 1000;
/** A dashboard left open gets new days when it asks again, so a few weeks are plenty. */
const AHEAD = 35;
export const MODES = ["all", "essential", "off"];
export const MAX = { events: 1500, hidden: 200 };

/* ------------------------------------------------------------------------------------------------ what MADP sends */
const ID = /^[a-z0-9][a-z0-9-]{1,63}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const COLOUR = /^#[0-9a-f]{6}$/i;
// names of the drawings and movements of the site's own animation engine, never markup
const PART = /^[\w:+./-]{0,120}$/;
const CATEGORIES = ["national", "international", "festival", "professional", "health", "community"];
const TONES = ["celebration", "awareness", "solemn"];

const is = {
    text: (max) => (v) => typeof v === "string" && v.length > 0 && v.length <= max && !/[<>]/.test(v),
    match: (re) => (v) => typeof v === "string" && re.test(v),
    list: (max, one) => (v) => Array.isArray(v) && v.length <= max && v.every(one),
    oneOf: (...all) => (v) => all.includes(v),
    flag: (v) => typeof v === "boolean",
};
const country = is.match(/^[A-Z]{2}$/);
const THEME = {
    pal: (v) => is.list(4, is.match(COLOUR))(v) && v.length === 4,
    hero: is.match(PART), land: is.match(PART), trim: is.match(PART), open: is.match(PART),
    with: is.list(12, is.match(PART)), layers: is.list(12, is.match(PART)), tap: is.list(12, is.match(PART)),
};
const EVENT = {
    id: is.match(ID), name: is.text(120), category: is.oneOf(...CATEGORIES), level: is.oneOf(1, 2, 3, 4), tone: is.oneOf(...TONES),
    start: is.match(DATE), end: is.match(DATE), from: is.match(DATE), to: is.match(DATE),
    countries: is.list(260, country), audiences: is.list(10, is.match(/^[a-z]{2,20}$/)), cultural: is.flag, boost: Number.isFinite,
    greeting: is.text(160), message: is.text(400),
};
/** Takes the known fields of one object, or names the first one that is wrong. */
const take = (shape, v, name) => {
    if (!v || typeof v !== "object") throw new AdminError("invalid_value", `${name} is missing`);
    const out = {};
    for (const [k, ok] of Object.entries(shape)) {
        if (!ok(v[k])) throw new AdminError("invalid_value", `${name}: ${k} is not valid`);
        out[k] = v[k];
    }
    return out;
};

/* ------------------------------------------------------------------------------------------------ kept calendar */
// Every dashboard that opens asks for this, so it is read from the database at most once a minute.
const KEEP = 60 * 1000;
const cache = new Map();
async function calendarOf(origin) {
    const hit = cache.get(origin);
    if (hit && hit.until > Date.now()) return hit.doc;
    const doc = await EventThemes.findOne({ origin }).lean();
    cache.set(origin, { doc, until: Date.now() + KEEP });
    return doc;
}

export async function adminGet(origin) {
    const [doc, chosen] = await Promise.all([
        EventThemes.findOne({ origin }).lean(),
        EventThemePref.aggregate([{ $match: { origin } }, { $group: { _id: "$mode", n: { $sum: 1 } } }]),
    ]);
    const n = (mode) => chosen.find((c) => c._id === mode)?.n || 0;
    return {
        on: Boolean(doc?.on),
        version: doc?.version || null,
        from: doc?.from || null,
        to: doc?.to || null,
        events: doc?.events?.length || 0,
        receivedAt: doc?.receivedAt || null,
        members: { all: n("all"), essential: n("essential"), off: n("off") },
    };
}

/** Replaces the whole calendar: { on, version, from, to, events }. One wrong event refuses all; the old one stays. */
export async function adminPut(origin, body = {}) {
    const head = take({ on: is.flag, version: is.match(/^[\w.-]{1,64}$/), from: is.match(DATE), to: is.match(DATE) }, body, "calendar");
    if (!Array.isArray(body.events) || body.events.length > MAX.events) throw new AdminError("invalid_value", `events is a list of at most ${MAX.events}`);
    const events = body.events.map((e, i) => ({
        ...take(EVENT, e, `event ${i + 1}`),
        ...(e.except === undefined ? {} : take({ except: is.list(260, country) }, e, `event ${i + 1}`)),
        theme: take(THEME, e.theme, `event ${i + 1} theme`),
    }));
    await EventThemes.updateOne({ origin }, { $set: { ...head, events, receivedAt: new Date() }, $setOnInsert: { origin } }, { upsert: true });
    cache.delete(origin);
    return adminGet(origin);
}

/* ------------------------------------------------------------------------------------------------ the member */
const NAMES = new Map();
try {
    const names = new Intl.DisplayNames(["en"], { type: "region" });
    for (let a = 65; a <= 90; a++)
        for (let b = 65; b <= 90; b++) {
            const code = String.fromCharCode(a, b), name = names.of(code);
            if (name && name !== code) NAMES.set(name.toLowerCase(), code);
        }
} catch {
    // without the names only two-letter codes are understood
}
// other names people use, the same ones as in MADP
for (const [name, code] of Object.entries({
    usa: "US", "united states of america": "US", america: "US", uk: "GB", england: "GB", scotland: "GB", wales: "GB", "great britain": "GB",
    uae: "AE", bharat: "IN", "south korea": "KR", "north korea": "KP", russia: "RU", "russian federation": "RU", vietnam: "VN",
    "viet nam": "VN", "hong kong": "HK", macau: "MO", macao: "MO", turkey: "TR", "czech republic": "CZ", "ivory coast": "CI",
    macedonia: "MK", swaziland: "SZ", burma: "MM", myanmar: "MM", palestine: "PS", holland: "NL", "cape verde": "CV", "east timor": "TL",
    "people's republic of china": "CN", "mainland china": "CN"
})) NAMES.set(name, code);
/** The member's country as a two-letter code, or "" (then only days that belong to every country are shown). */
export function countryOf(user) {
    const address = Array.isArray(user?.address) ? user.address[0] : user?.address;
    const raw = String(address?.country || user?.country || "").trim();
    return /^[a-z]{2}$/i.test(raw) ? raw.toUpperCase() : NAMES.get(raw.toLowerCase()) || "";
}

const prefsOf = (d) => ({ mode: MODES.includes(d?.mode) ? d.mode : "all", hidden: d?.hidden || [] });
const member = (req) => (req.user?._id && !req.user.isApp ? { origin: req.origin, user: String(req.user._id) } : null);
const iso = (t) => new Date(t).toISOString().slice(0, 10);

/** What a dashboard needs: the coming days for this member, and what they chose. */
export async function forMember(req, now = new Date()) {
    const key = member(req);
    if (!key) return { on: false, country: "", events: [], prefs: prefsOf() };
    const [doc, pref] = await Promise.all([calendarOf(req.origin), EventThemePref.findOne(key).lean()]);
    const code = countryOf(req.user);
    const prefs = prefsOf(pref);
    // a day around the edges, because "today" is the member's own date
    const from = iso(now.getTime() - DAY), to = iso(now.getTime() + AHEAD * DAY);
    const events = !doc?.on ? [] : doc.events.filter((e) =>
        e.to >= from && e.from <= to
        && (!e.countries.length || e.countries.includes(code))
        && !e.except?.includes(code));
    return { on: Boolean(doc?.on), country: code, events, prefs };
}

/** Saves what the member wants to see: { mode: all | essential | off, hidden: [event ids] }. */
export async function saveChoice(req, body = {}) {
    const key = member(req);
    if (!key) throw new Error("Invalid request");
    // an admin who looks at a member's account does not change the member's choice
    if (req.adminSession) return prefsOf(await EventThemePref.findOne(key).lean());
    if (!MODES.includes(body.mode) || !is.list(MAX.hidden, is.match(ID))(body.hidden)) throw new Error("Invalid request");
    const next = { mode: body.mode, hidden: [...new Set(body.hidden)] };
    const write = () => EventThemePref.updateOne(key, { $set: next }, { upsert: true });
    await write().catch((e) => {
        if (e?.code === 11000) return write(); // two tabs at once: the other one made the record
        throw e;
    });
    return next;
}
