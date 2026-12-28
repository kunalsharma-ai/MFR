// The "please finish your profile" pop-up of the member area (MADP Panel API Contract 1.16.0, admin.profile_prompt;
// approved by Kunal on 28 Dec 2026). Rules only, no AI:
//   - a member with at least one required, applicable question unanswered in a profile that is open to them sees it when
//     they come to the member area (profilePromptPending.js works that out from the live answers);
//   - at most once per gapDays; after "Later" it stays quiet for laterDays;
//   - never for a segment that is switched off (every segment is off until MADP switches it on), for a teen without the
//     guardian's consent, or in an admin session (req.adminSession; only MFR marks those).
// MADP sets the switches, the words and the days, and reads how many members saw it, opened it and finished. The same
// file is used by the T2O, MFR and MHO backends; only profilePromptPending.js differs.
import { Profile, ProfilePrompt, ProfilePromptSetting } from "../model/index.js";
import { AdminError } from "../admin/http.js";
import { pendingFor, DEFAULT_TEXT, EXTRA_CATEGORIES } from "./profilePromptPending.js";

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
// "once a day" means the member's next day, not 24 hours to the minute: someone who comes at 9:00 and then at 8:30 the
// next morning is asked again
const SLACK = 4 * HOUR;
export const EVENTS = ["shown", "open", "later"];
export const LIMITS = { title: 80, message: 300, button: 30, gapDays: [1, 30], laterDays: [1, 60] };
export const DEFAULTS = Object.freeze({ ...DEFAULT_TEXT, gapDays: 1, laterDays: 3 });

const low = (v) => String(v ?? "").trim().toLowerCase();
const live = { isActive: { $ne: false }, isDeleted: { $ne: true } };

/* ------------------------------------------------------------------------------------------------ settings */
const view = (d) => ({
    on: (d?.on || []).map(low),
    title: d?.title || DEFAULTS.title,
    message: d?.message || DEFAULTS.message,
    button: d?.button || DEFAULTS.button,
    gapDays: d?.gapDays ?? DEFAULTS.gapDays,
    laterDays: d?.laterDays ?? DEFAULTS.laterDays,
});
const settingOf = (origin) => ProfilePromptSetting.findOne({ origin }).lean();

/* ------------------------------------------------------------------------------------------------ the member */
/** Why the pop-up stays closed right now, or null when it may open. state: the member's ProfilePrompt record. */
export function quietReason(state, settings, now = new Date()) {
    const at = now.getTime();
    if (state?.laterUntil && new Date(state.laterUntil).getTime() > at) return "later";
    if (state?.lastShownAt && at - new Date(state.lastShownAt).getTime() < settings.gapDays * DAY - SLACK) return "gap";
    return null;
}

export const fill = (text, { name, left }) =>
    String(text).replace(/\{name\}/g, () => name || "there").replace(/\{left\}/g, () => String(left));

const notAMember = (req) => !req.user?._id || req.user.isApp || Boolean(req.adminSession);

/** What the member area asks when it opens: { show: false } or the pop-up and the profile it leads to. */
export async function promptFor(req, now = new Date()) {
    if (notAMember(req)) return { show: false };
    const settings = view(await settingOf(req.origin));
    if (!settings.on.includes(low(req.user.category))) return { show: false };
    const key = { origin: req.origin, user: String(req.user._id) };
    const state = await ProfilePrompt.findOne(key).lean();
    const quiet = quietReason(state, settings, now);
    // nothing to show and nothing to follow up: no need to work out the profile
    if (quiet && (!state?.shown || state.completedAt)) return { show: false };
    const pending = await pendingFor(req);
    if (!pending) return { show: false };
    if (!pending.left) {
        // everything is answered: count the member as finished, once
        if (state?.shown && !state.completedAt) await ProfilePrompt.updateOne({ ...key, completedAt: null }, { $set: { completedAt: now } });
        return { show: false };
    }
    if (quiet) return { show: false };
    const words = { name: String(req.user.name?.first || "").trim(), left: pending.left };
    return {
        show: true,
        title: fill(settings.title, words),
        message: fill(settings.message, words),
        button: settings.button,
        left: pending.left,
        slug: pending.slug,
    };
}

/** The member saw it, pressed the button or chose Later. */
export async function record(req, event, now = new Date()) {
    if (!EVENTS.includes(event)) throw new Error("Invalid request");
    if (notAMember(req)) return { recorded: false };
    const settings = view(await settingOf(req.origin));
    const category = low(req.user.category);
    if (!settings.on.includes(category)) return { recorded: false };
    const key = { origin: req.origin, user: String(req.user._id) };
    const update =
        event === "shown"
            ? { $inc: { shown: 1 }, $set: { category, lastShownAt: now, completedAt: null }, $setOnInsert: { firstShownAt: now } }
            : event === "open"
                ? { $inc: { opened: 1 }, $set: { lastOpenedAt: now } }
                : { $inc: { later: 1 }, $set: { laterUntil: new Date(now.getTime() + settings.laterDays * DAY) } };
    // only "shown" starts a record; the two buttons belong to a pop-up that was shown
    const write = () => ProfilePrompt.updateOne(key, update, { upsert: event === "shown" });
    const r = await write().catch((e) => {
        if (e?.code === 11000) return write(); // two tabs at once: the other one made the record
        throw e;
    });
    return { recorded: Boolean(r.matchedCount || r.upsertedCount) };
}

/* ------------------------------------------------------------------------------------------------ MADP */
const categoriesOf = async (origin) =>
    [...new Set([...(await Profile.distinct("category", { origin, ...live })).map(low), ...EXTRA_CATEGORIES])].filter(Boolean).sort();

export async function adminGet(origin) {
    const [doc, categories, counts] = await Promise.all([
        settingOf(origin),
        categoriesOf(origin),
        ProfilePrompt.aggregate([
            { $match: { origin, shown: { $gt: 0 } } },
            { $group: {
                _id: "$category",
                members: { $sum: 1 },
                shown: { $sum: "$shown" },
                opened: { $sum: { $cond: [{ $gt: ["$opened", 0] }, 1, 0] } },
                later: { $sum: { $cond: [{ $gt: ["$later", 0] }, 1, 0] } },
                completed: { $sum: { $cond: [{ $ne: [{ $ifNull: ["$completedAt", null] }, null] }, 1, 0] } },
            } },
        ]),
    ]);
    const { on, ...rest } = view(doc);
    const by = new Map(counts.map((c) => [c._id, c]));
    return {
        ...rest,
        segments: [...new Set([...categories, ...on])].map((category) => {
            const c = by.get(category);
            return {
                category,
                on: on.includes(category),
                members: c?.members || 0, shown: c?.shown || 0, opened: c?.opened || 0, later: c?.later || 0, completed: c?.completed || 0,
            };
        }),
        defaults: DEFAULTS,
        limits: LIMITS,
        updatedBy: doc?.updatedBy || null,
        updatedAt: doc?.changedAt || null,
        reason: doc?.reason || null,
    };
}

const text = (v, name) => {
    const s = String(v ?? "").replace(/\s+/g, " ").trim();
    if (!s) throw new AdminError("invalid_value", `${name} is empty`);
    if (s.length > LIMITS[name]) throw new AdminError("invalid_value", `${name} is at most ${LIMITS[name]} characters`);
    if (/[<>]/.test(s)) throw new AdminError("invalid_value", `${name} is plain text`);
    return s;
};
const days = (v, name) => {
    const [min, max] = LIMITS[name];
    if (!Number.isInteger(v) || v < min || v > max) throw new AdminError("invalid_value", `${name} is a whole number from ${min} to ${max}`);
    return v;
};

/** Saves the whole setting: { on: [categories], title, message, button, gapDays, laterDays, reason }. */
export async function adminPut(origin, body = {}, actor) {
    const reason = String(body.reason ?? "").trim();
    if (reason.length < 5) throw new AdminError("reason_required", "A reason is required");
    if (!Array.isArray(body.on)) throw new AdminError("invalid_value", "on is a list of segments");
    const on = [...new Set(body.on.map(low))];
    const known = await categoriesOf(origin);
    const unknown = on.find((c) => !known.includes(c));
    if (unknown !== undefined) throw new AdminError("invalid_value", `"${unknown}" is not a segment of this panel`);
    const next = {
        on,
        title: text(body.title, "title"),
        message: text(body.message, "message"),
        button: text(body.button, "button"),
        gapDays: days(body.gapDays, "gapDays"),
        laterDays: days(body.laterDays, "laterDays"),
    };
    await ProfilePromptSetting.updateOne(
        { origin },
        { $set: { ...next, reason: reason.slice(0, 500), updatedBy: String(actor || "").slice(0, 80), changedAt: new Date() }, $setOnInsert: { origin } },
        { upsert: true },
    );
    return adminGet(origin);
}
