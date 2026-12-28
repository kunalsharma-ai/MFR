// Social Media Rewards (MADP Panel API Contract 1.18.0, admin.social_rewards; approved by Kunal on 28 Dec 2026).
//
// Members post, share a story, make a reel or video, or follow the brand, send the link and/or a screenshot here, and get
// points after a check. MADP is in charge: it sets which activity is on for whom and what it is worth, reviews every
// submission, and releases the points with its own transaction id. This panel keeps the submissions and credits its
// normal points ledger, once per transaction id.
//
//   submitted -> under_verification -> approved -> reward_processing -> credited
//                        |-> rejected   |-> resubmit (the member corrects it) -> submitted
//
// The waiting days start on the day the member sends it. How long the post must stay public (keepUntil) is a separate
// date, because a story ends after 24 hours. Points are never credited before dueAt.
// The same file is used by the T2O, MFR and MHO backends; only socialRewardsPanel.js differs.
import crypto from "crypto";
import fs from "fs";
import path from "path";
import mongoose from "mongoose";
import { Profile, ProfilePrompt, SocialReward, SocialRewardPrompt, SocialRewardSetting, User } from "../model/index.js";
import { AdminError } from "../admin/http.js";
import { maskEmail } from "../admin/mask.js";
import { query as audienceQuery } from "../admin/audiences.js";
import { promptFor as profilePromptFor } from "./profilePrompt.js";
import { EXTRA_CATEGORIES } from "./profilePromptPending.js";
import { PLATFORMS, onPlatform, platformOf, readHandle, readLink } from "./socialLinks.js";
import { ACCOUNTS, creditPoints, findShot, guardianAgreed, legacyFollow, storeShot } from "./socialRewardsPanel.js";

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
export const STATUSES = ["submitted", "under_verification", "approved", "reward_processing", "credited", "rejected", "resubmit"];
const WAITING = ["submitted", "under_verification"];
export const EVENTS = ["shown", "open", "later"];
export const LIMITS = { title: 80, message: 300, button: 30, tag: 120, points: [1, 100000], keepHours: [1, 720], perMonth: [1, 31], waitDays: [1, 30], laterDays: [1, 60], maxShown: [1, 10] };

// What each activity needs. `once`: one time per official account; the others have a number per 30 days.
export const ACTIVITIES = {
    video: { link: true, shot: false, points: 300, keepHours: 168, perMonth: 4 },
    post: { link: true, shot: false, points: 200, keepHours: 168, perMonth: 4 },
    story: { link: false, shot: true, points: 150, keepHours: 24, perMonth: 4 },
    subscribe: { handle: true, shot: true, once: true, points: 150, keepHours: 168, perMonth: 1, platforms: ["youtube"] },
    follow: { handle: true, shot: true, once: true, points: 100, keepHours: 168, perMonth: 1, platforms: PLATFORMS.filter((p) => p !== "youtube") },
    share: { either: true, points: 100, keepHours: 168, perMonth: 4 },
};
const KEYS = Object.keys(ACTIVITIES);
const START_ON = ["video", "post", "story"]; // the start Kunal chose: follows, shares and subscriptions wait for him
export const POPUP = Object.freeze({
    title: "NEW! Earn Rewards by Engaging on Social Media!",
    message: "Create stories, publish posts, and make reels about us. Turn your social media engagement into reward points!",
    button: "Explore & Earn Rewards",
    laterDays: 3,
    maxShown: 3,
});

const low = (v) => String(v ?? "").trim().toLowerCase();
const oid = (v) => new mongoose.Types.ObjectId(String(v));
const isId = (v) => /^[a-f0-9]{24}$/i.test(String(v || ""));
const isTeen = (category) => low(category).includes("minor");
const live = { isActive: { $ne: false }, isDeleted: { $ne: true } };

/** A problem the member can fix, said in plain words. */
export class SubmitError extends Error {
    constructor(message, status = 422) { super(message); this.status = status; }
}

/* ------------------------------------------------------------------------------------------------ settings */
const categoriesOf = async (origin) =>
    [...new Set([...(await Profile.distinct("category", { origin, ...live })).map(low), ...EXTRA_CATEGORIES])].filter(Boolean).sort();

async function settingsOf(origin) {
    const doc = await SocialRewardSetting.findOne({ origin }).lean();
    const adults = doc?.activities && doc?.popup ? [] : (await categoriesOf(origin)).filter((c) => !isTeen(c));
    const saved = new Map((doc?.activities || []).map((a) => [a.key, a]));
    return {
        doc,
        live: doc?.live === true,
        activities: KEYS.map((key) => {
            const { points, keepHours, perMonth } = ACTIVITIES[key];
            return saved.get(key) || { key, on: START_ON.includes(key) ? adults : [], points, keepHours, perMonth };
        }),
        accounts: doc?.accounts || ACCOUNTS,
        tag: doc?.tag ?? "",
        waitDays: doc?.waitDays ?? 7,
        teensConfirmed: doc?.teensConfirmed === true,
        popup: doc?.popup || { on: adults, ...POPUP },
    };
}

const notAMember = (req) => !req.user?._id || req.user.isApp || Boolean(req.adminSession);

/** The activities this member may do now; none when the section is not live for them. */
async function openTo(req, settings) {
    if (notAMember(req) || !settings.live) return [];
    const category = low(req.user.category);
    const list = settings.activities.filter((a) => a.on.includes(category));
    if (!list.length) return [];
    if (isTeen(category) && !(settings.teensConfirmed && (await guardianAgreed(req)))) return [];
    return list
        .map((a) => ({ ...a, platforms: settings.accounts.map((x) => x.platform).filter((p) => (ACTIVITIES[a.key].platforms || PLATFORMS).includes(p)) }))
        .filter((a) => a.platforms.length);
}

/** Express handler for GET and POST /me/social-rewards: SubmitErrors keep their own status and words. */
export const memberRoute = (work) => async (req, res) => {
    try {
        return res.json({ status: "success", message: "", data: await work(req) });
    } catch (e) {
        if (e instanceof SubmitError) return res.status(e.status).json({ status: "error", message: e.message, data: null });
        console.error("social rewards:", e.message);
        return res.status(500).json({ status: "error", message: "Something went wrong. Please try again.", data: null });
    }
};

/** Whether the older "follow us and earn" card is replaced for this member (routes for POST /follow-social/verify). */
export async function replacesFollowCard(req) {
    return (await openTo(req, await settingsOf(req.origin))).length > 0;
}

/* ------------------------------------------------------------------------------------------------ the member */
const own = (r) => ({
    id: String(r._id),
    activity: r.activity,
    platform: r.platform,
    url: r.url,
    handle: r.handle,
    comment: r.comment,
    hasScreenshot: Boolean(r.screenshot),
    status: r.status,
    points: r.finalPoints ?? r.points,
    submittedAt: r.submittedAt,
    keepUntil: r.keepUntil,
    dueAt: r.dueAt,
    approvedAt: ["approved", "reward_processing", "credited"].includes(r.status) ? r.decidedAt : null,
    creditedAt: r.creditedAt || null,
    transactionId: r.status === "credited" ? r.txId : null,
    // an approval's reason is the admins' own note; the other two are written for the member
    reason: ["rejected", "resubmit"].includes(r.status) ? r.reason : "",
});

const monthAgo = (now) => new Date(now.getTime() - 30 * DAY);

/** Everything the member's Social Media Rewards page shows. */
export async function sectionFor(req, now = new Date()) {
    const settings = await settingsOf(req.origin);
    const [open, rows] = await Promise.all([
        openTo(req, settings),
        notAMember(req) ? [] : SocialReward.find({ origin: req.origin, user: req.user._id }).sort({ submittedAt: -1 }).limit(200).lean(),
    ]);
    if (!open.length && !rows.length) return { show: false };
    const counts = (r) => r.status !== "rejected";
    const activities = await Promise.all(open.map(async (a) => {
        const { link = false, shot = false, handle = false, either = false, once = false } = ACTIVITIES[a.key];
        const mine = rows.filter((r) => r.activity === a.key && counts(r));
        const done = once ? await claimed(req, a, mine) : [];
        return {
            key: a.key, points: a.points, keepHours: a.keepHours, perMonth: a.perMonth, once,
            needs: { link, shot, handle, either },
            platforms: a.platforms,
            done,
            left: once ? a.platforms.length - done.length : Math.max(0, a.perMonth - mine.filter((r) => r.submittedAt > monthAgo(now)).length),
        };
    }));
    const credited = rows.filter((r) => r.status === "credited");
    return {
        show: true,
        open: open.length > 0,
        activities,
        accounts: settings.accounts,
        tag: settings.tag,
        waitDays: settings.waitDays,
        submissions: rows.map(own),
        totals: {
            credited: credited.reduce((n, r) => n + r.finalPoints, 0),
            waiting: rows.filter((r) => [...WAITING, "approved", "reward_processing"].includes(r.status)).reduce((n, r) => n + (r.finalPoints ?? r.points), 0),
        },
    };
}

/** The official accounts this member already claimed, here or on the older follow card. */
async function claimed(req, activity, mine) {
    const here = new Set(mine.map((r) => r.platform));
    const before = await Promise.all(activity.platforms.map((p) => (here.has(p) ? true : legacyFollow(req.origin, req.user._id, p))));
    return activity.platforms.filter((_, i) => before[i]);
}

const SHOT_MAX = 5 * 1024 * 1024;
const MIME = { jpg: "image/jpeg", png: "image/png", webp: "image/webp" };
const SHOT_TYPES = [
    ["jpg", (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff],
    ["png", (b) => b.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex"))],
    ["webp", (b) => b.toString("latin1", 0, 4) === "RIFF" && b.toString("latin1", 8, 12) === "WEBP"],
];
function readUpload(file) {
    if (!file) return null;
    if (Array.isArray(file)) throw new SubmitError("Please attach one screenshot.");
    const data = file.data;
    if (!Buffer.isBuffer(data) || !data.length) throw new SubmitError("We could not read that screenshot. Please attach it again.");
    if (data.length > SHOT_MAX) throw new SubmitError("The screenshot is too large. Please keep it under 5 MB.");
    const ext = SHOT_TYPES.find(([, is]) => data.length > 12 && is(data))?.[0]; // from the bytes, not from the name
    if (!ext) throw new SubmitError("The screenshot must be a JPG, PNG or WebP image.");
    return { file, name: `${crypto.randomBytes(12).toString("hex")}.${ext}`, hash: crypto.createHash("sha256").update(data).digest("hex") };
}

function readShot(name) {
    try {
        const file = findShot(name);
        return file ? { contentType: MIME[path.extname(file).slice(1).toLowerCase()] || "application/octet-stream", data: fs.readFileSync(file).toString("base64") } : null;
    } catch {
        return null;
    }
}
function removeShot(name) {
    try { fs.unlinkSync(findShot(name)); } catch { /* already gone */ }
}

/** A new submission, or the corrected one of a submission MADP sent back (body.id). */
export async function submit(req, now = new Date()) {
    const body = req.body || {};
    const settings = await settingsOf(req.origin);
    const open = await openTo(req, settings);
    if (!open.length) throw new SubmitError("Social Media Rewards is not open for your account right now.", 403);
    const user = req.user._id;
    let old = null;
    if (body.id) {
        old = isId(body.id) ? await SocialReward.findOne({ _id: body.id, origin: req.origin, user }).lean() : null;
        if (!old) throw new SubmitError("We could not find that submission.", 404);
        if (old.status !== "resubmit") throw new SubmitError("This submission can't be changed any more.", 409);
    }
    const activity = open.find((a) => a.key === (old ? old.activity : low(body.activity)));
    if (!activity) throw new SubmitError(old ? "This activity is closed right now." : "Please choose one of the activities.");
    const needs = ACTIVITIES[activity.key];
    const platform = old ? old.platform : platformOf(body.platform);
    if (!activity.platforms.includes(platform)) throw new SubmitError("Please choose the social media platform.");

    const rawLink = String(body.url ?? "").trim();
    const link = rawLink ? readLink(platform, rawLink) : null;
    if (rawLink && !link) throw new SubmitError("Please paste the full public link of the post itself, not of a profile or another site.");
    if (needs.link && !link) throw new SubmitError("Please paste the public link of your post or video.");
    const who = needs.handle ? readHandle(platform, body.handle) : null;
    if (needs.handle && !who) throw new SubmitError("Please enter your account name on this platform.");
    const shot = readUpload(req.files?.screenshot);
    const hasShot = Boolean(shot || old?.screenshot);
    if (needs.shot && !hasShot) throw new SubmitError("Please attach a screenshot.");
    if (needs.either && !link && !hasShot) throw new SubmitError("Please paste a link or attach a screenshot.");
    const comment = String(body.comment ?? "").trim();
    if (comment.length > 500) throw new SubmitError("Please keep the comment under 500 characters.");

    const others = { origin: req.origin, status: { $ne: "rejected" }, ...(old ? { _id: { $ne: old._id } } : {}) };
    if (needs.once) {
        if ((await SocialReward.exists({ ...others, user, activity: activity.key, platform })) || (await legacyFollow(req.origin, user, platform)))
            throw new SubmitError("You already sent this account. It can earn points once.", 409);
        if (await SocialReward.exists({ ...others, activity: activity.key, platform, handleKey: who.key, user: { $ne: user } }))
            throw new SubmitError("This account name was already sent by another member.", 409);
    } else if (!old && (await SocialReward.countDocuments({ ...others, user, activity: activity.key, submittedAt: { $gt: monthAgo(now) } })) >= activity.perMonth)
        throw new SubmitError("You have reached the limit for this activity. Please try again later this month, or choose another one.", 409);

    if (shot) {
        try {
            await storeShot(shot.name, shot.file);
        } catch (e) {
            console.error("social rewards: the screenshot could not be stored:", e.message);
            throw new SubmitError("Your screenshot could not be saved. Please try again in a few minutes.", 500);
        }
    }
    // the days start again only when the corrected submission is about another post
    const start = old && (link?.key || "") === old.linkKey ? old.submittedAt : now;
    const fields = {
        url: link?.url || "", linkKey: link?.key || "", handle: who?.handle || "", handleKey: who?.key || "", comment,
        ...(shot ? { screenshot: shot.name, shotHash: shot.hash } : {}),
        status: "submitted", submittedAt: start,
        keepUntil: new Date(start.getTime() + activity.keepHours * HOUR),
        dueAt: new Date(start.getTime() + settings.waitDays * DAY),
        ...(link ? { liveLink: link.key } : {}),
    };
    try {
        if (old) {
            const saved = await SocialReward.findOneAndUpdate(
                { _id: old._id, status: "resubmit" },
                { $set: fields, ...(link ? {} : { $unset: { liveLink: "" } }), $push: { log: { status: "submitted", at: now } } },
                { new: true },
            ).lean();
            if (!saved) throw new SubmitError("This submission was changed in the meantime. Please reload the page.", 409);
            if (shot && old.screenshot) removeShot(old.screenshot);
            return own(saved);
        }
        const doc = await SocialReward.create({
            ...fields, origin: req.origin, user, category: low(req.user.category), activity: activity.key, platform, points: activity.points,
            ...(needs.once ? { onceKey: `${user}:${activity.key}:${platform}` } : {}),
            log: [{ status: "submitted", at: now }],
        });
        return own(doc.toObject());
    } catch (e) {
        if (shot) removeShot(shot.name);
        if (e?.code === 11000) throw new SubmitError(needs.once ? "You already sent this account. It can earn points once." : "This post was already sent. Each post can earn points once.", 409);
        throw e;
    }
}

/* ------------------------------------------------------------------------------------------------ launch pop-up */
/**
 * { show, section, open, ... }: `section` puts the page in the menu, `open` the banner on the dashboard, `show` opens the
 * pop-up. It never opens in the same visit as the "complete your profile" one, which goes first.
 */
export async function popupFor(req, now = new Date()) {
    const settings = await settingsOf(req.origin);
    const open = await openTo(req, settings);
    if (!open.length) {
        const sent = !notAMember(req) && Boolean(await SocialReward.exists({ origin: req.origin, user: req.user._id }));
        return { show: false, section: sent, open: false };
    }
    const key = { origin: req.origin, user: String(req.user._id) };
    const [state, profile] = await Promise.all([SocialRewardPrompt.findOne(key).lean(), ProfilePrompt.findOne(key).select("lastShownAt").lean()]);
    const quiet = { show: false, section: true, open: true, offers: open.map((a) => ({ key: a.key, points: a.points })) };
    if (!settings.popup.on.includes(low(req.user.category))) return quiet;
    if (state?.openedAt || (state?.shown || 0) >= settings.popup.maxShown) return quiet;
    if (state?.laterUntil && state.laterUntil > now) return quiet;
    const recent = (at, ms) => at && now.getTime() - new Date(at).getTime() < ms;
    if (recent(state?.lastShownAt, 20 * HOUR) || recent(profile?.lastShownAt, 12 * HOUR)) return quiet;
    if ((await profilePromptFor(req, now)).show) return quiet;
    const { title, message, button } = settings.popup;
    return { ...quiet, show: true, title, message, button };
}

export async function record(req, event, now = new Date()) {
    if (!EVENTS.includes(event)) throw new Error("Invalid request");
    const settings = await settingsOf(req.origin);
    if (!(await openTo(req, settings)).length) return { recorded: false };
    const key = { origin: req.origin, user: String(req.user._id) };
    const category = low(req.user.category);
    const update =
        event === "shown"
            ? { $inc: { shown: 1 }, $set: { category, lastShownAt: now } }
            : event === "open"
                ? { $set: { category, openedAt: now } }
                : { $inc: { later: 1 }, $set: { laterUntil: new Date(now.getTime() + settings.popup.laterDays * DAY) } };
    const write = () => SocialRewardPrompt.updateOne(key, update, { upsert: event !== "later" });
    const r = await write().catch((e) => {
        if (e?.code === 11000) return write(); // two tabs at once
        throw e;
    });
    return { recorded: Boolean(r.matchedCount || r.upsertedCount) };
}

/** A member deleted for good: their submissions, screenshots and pop-up record go too. */
export async function forget(origin, user) {
    const shots = await SocialReward.distinct("screenshot", { origin, user: oid(user) });
    await Promise.all([SocialReward.deleteMany({ origin, user: oid(user) }), SocialRewardPrompt.deleteMany({ origin, user: String(user) })]);
    shots.filter(Boolean).forEach(removeShot);
}

/* ------------------------------------------------------------------------------------------------ MADP: settings */
export async function adminSettings(origin) {
    const [s, categories, prompts, counts] = await Promise.all([
        settingsOf(origin),
        categoriesOf(origin),
        SocialRewardPrompt.aggregate([
            { $match: { origin } },
            { $group: { _id: "$category", saw: { $sum: { $cond: [{ $gt: ["$shown", 0] }, 1, 0] } }, opened: { $sum: { $cond: [{ $ne: [{ $ifNull: ["$openedAt", null] }, null] }, 1, 0] } }, later: { $sum: { $cond: [{ $gt: ["$later", 0] }, 1, 0] } } } },
        ]),
        SocialReward.aggregate([{ $match: { origin } }, { $group: { _id: "$status", n: { $sum: 1 }, points: { $sum: { $ifNull: ["$finalPoints", "$points"] } } } }]),
    ]);
    const { doc, ...settings } = s;
    const by = new Map(prompts.map((p) => [p._id, p]));
    const of = (st) => counts.find((c) => c._id === st);
    return {
        ...settings,
        segments: categories.map((category) => ({ category, teen: isTeen(category), saw: by.get(category)?.saw || 0, opened: by.get(category)?.opened || 0, later: by.get(category)?.later || 0 })),
        counts: Object.fromEntries(STATUSES.map((st) => [st, of(st)?.n || 0])),
        points: { waiting: (of("approved")?.points || 0) + (of("reward_processing")?.points || 0), credited: of("credited")?.points || 0 },
        platforms: PLATFORMS,
        updatedBy: doc?.updatedBy || null,
        updatedAt: doc?.changedAt || null,
        reason: doc?.reason || null,
    };
}

const bad = (message) => { throw new AdminError("invalid_value", message); };
function text(v, name, empty = false) {
    const s = String(v ?? "").replace(/\s+/g, " ").trim();
    if (!s && !empty) bad(`${name} is empty`);
    if (s.length > LIMITS[name]) bad(`${name} is at most ${LIMITS[name]} characters`);
    if (/[<>]/.test(s)) bad(`${name} is plain text`);
    return s;
}
function whole(v, name) {
    const [min, max] = LIMITS[name];
    if (!Number.isInteger(v) || v < min || v > max) bad(`${name} is a whole number from ${min} to ${max}`);
    return v;
}
const reasonOf = (body) => {
    const reason = String(body?.reason ?? "").trim();
    if (reason.length < 5) throw new AdminError("reason_required", "A reason is required");
    return reason.slice(0, 500);
};

/** Saves everything at once: { live, activities, accounts, tag, waitDays, teensConfirmed, popup, reason }. */
export async function adminSave(origin, body = {}, actor) {
    const reason = reasonOf(body);
    const known = await categoriesOf(origin);
    const segments = (list, name) => {
        if (!Array.isArray(list)) bad(`${name} is a list of segments`);
        const on = [...new Set(list.map(low))];
        const unknown = on.find((c) => !known.includes(c));
        if (unknown !== undefined) bad(`"${unknown}" is not a segment of this panel`);
        return on;
    };
    if (typeof body.live !== "boolean") bad("live is true or false");
    if (!Array.isArray(body.activities) || body.activities.length !== KEYS.length || !KEYS.every((k) => body.activities.some((a) => a?.key === k)))
        bad(`activities lists each of ${KEYS.join(", ")} once`);
    const waitDays = whole(body.waitDays, "waitDays");
    const activities = KEYS.map((key) => {
        const a = body.activities.find((x) => x.key === key);
        const keepHours = whole(a.keepHours, "keepHours");
        if (keepHours > waitDays * 24) bad("A post can't have to stay longer than the days before the points");
        return { key, on: segments(a.on, "on"), points: whole(a.points, "points"), keepHours, perMonth: whole(a.perMonth, "perMonth") };
    });
    if (!Array.isArray(body.accounts)) bad("accounts is a list");
    const accounts = body.accounts.map((a) => {
        const platform = platformOf(a?.platform);
        const url = String(a?.url ?? "").trim();
        if (!PLATFORMS.includes(platform)) bad(`platform is one of ${PLATFORMS.join(", ")}`);
        if (url.length > 300 || !onPlatform(platform, url)) bad(`The ${platform} account needs its https:// link on ${platform}`);
        return { platform, url };
    });
    if (new Set(accounts.map((a) => a.platform)).size !== accounts.length) bad("One account per platform");
    if (body.live && !accounts.length) bad("Add at least one official account first");
    const p = body.popup || {};
    const popup = { on: segments(p.on, "popup.on"), title: text(p.title, "title"), message: text(p.message, "message"), button: text(p.button, "button"), laterDays: whole(p.laterDays, "laterDays"), maxShown: whole(p.maxShown, "maxShown") };
    const teensConfirmed = body.teensConfirmed === true;
    if (!teensConfirmed && [...activities, popup].some((x) => x.on.some(isTeen)))
        throw new AdminError("teens_not_confirmed", "Teens can be switched on only after the guardian wording is approved");
    await SocialRewardSetting.updateOne(
        { origin },
        { $set: { live: body.live, activities, accounts, tag: text(body.tag, "tag", true), waitDays, teensConfirmed, popup, reason, updatedBy: String(actor || "").slice(0, 80), changedAt: new Date() }, $setOnInsert: { origin } },
        { upsert: true },
    );
    return adminSettings(origin);
}

/* ------------------------------------------------------------------------------------------------ MADP: submissions */
const short = (u) => [u?.name?.first, u?.name?.last ? `${String(u.name.last)[0]}.` : ""].filter(Boolean).join(" ") || "Member";
const adminView = (r, u) => ({
    id: String(r._id),
    member: { id: String(r.user), name: short(u), email: u ? maskEmail(u.mail) : "", segment: r.category || "" },
    activity: r.activity, platform: r.platform, url: r.url, linkKey: r.linkKey, handle: r.handle, handleKey: r.handleKey, comment: r.comment,
    hasScreenshot: Boolean(r.screenshot), shotHash: r.shotHash,
    status: r.status, points: r.points, finalPoints: r.finalPoints ?? null, transactionId: r.txId || null,
    submittedAt: r.submittedAt, keepUntil: r.keepUntil, dueAt: r.dueAt,
    decidedAt: r.decidedAt || null, decidedBy: r.decidedBy || null, reason: r.reason || "", creditedAt: r.creditedAt || null,
    log: r.log || [],
});

/** One page of submissions, newest first. `due=1`: only those whose waiting days are over, oldest first. */
export async function adminList(origin, q = {}, now = new Date()) {
    const status = String(q.status || "all");
    const wanted = status === "waiting" ? WAITING : status.split(",");
    if (status !== "all" && wanted.some((s) => !STATUSES.includes(s))) bad(`status is all, waiting or some of ${STATUSES.join(", ")}`);
    const page = Math.max(1, Math.floor(Number(q.page)) || 1);
    const pageSize = Math.min(100, Math.max(1, Math.floor(Number(q.limit)) || 50));
    const base = { origin };
    if (q.member) {
        if (!isId(q.member)) bad("member is a member id");
        base.user = oid(q.member);
    }
    const f = { ...base, ...(status === "all" ? {} : { status: { $in: wanted } }) };
    if (q.activity) f.activity = String(q.activity);
    if (q.platform) f.platform = platformOf(q.platform);
    const due = String(q.due || "") === "1";
    if (due) f.dueAt = { $lte: now };
    const [rows, total, counts] = await Promise.all([
        SocialReward.find(f).sort(due ? { dueAt: 1, _id: 1 } : { submittedAt: -1, _id: -1 }).skip((page - 1) * pageSize).limit(pageSize).lean(),
        SocialReward.countDocuments(f),
        SocialReward.aggregate([{ $match: base }, { $group: { _id: "$status", n: { $sum: 1 } } }]),
    ]);
    const users = await User.find({ _id: { $in: rows.map((r) => r.user) }, origin }).select("name mail").lean();
    const by = new Map(users.map((u) => [String(u._id), u]));
    return {
        total, page, pageSize,
        counts: Object.fromEntries(STATUSES.map((s) => [s, counts.find((c) => c._id === s)?.n || 0])),
        items: rows.map((r) => adminView(r, by.get(String(r.user)))),
    };
}

const find = async (origin, id) => {
    const r = isId(id) ? await SocialReward.findOne({ _id: id, origin }).lean() : null;
    if (!r) throw new AdminError("not_found", "Not found", 404);
    return r;
};

/** One submission with its screenshot (base64) and what else the member sent. */
export async function adminOne(origin, id) {
    const r = await find(origin, id);
    const [u, mine] = await Promise.all([
        User.findOne({ _id: r.user, origin }).select("name mail").lean(),
        SocialReward.aggregate([{ $match: { origin, user: r.user, _id: { $ne: r._id } } }, { $group: { _id: "$status", n: { $sum: 1 } } }]),
    ]);
    return { ...adminView(r, u), memberCounts: Object.fromEntries(STATUSES.map((s) => [s, mine.find((c) => c._id === s)?.n || 0])), screenshot: r.screenshot ? readShot(r.screenshot) : null };
}

// action -> the statuses it starts from and the one it ends in
const MOVES = {
    check: [["submitted"], "under_verification"],
    approve: [WAITING, "approved"],
    reject: [[...WAITING, "approved"], "rejected"],
    resubmit: [WAITING, "resubmit"],
    recheck: [["approved"], "under_verification"],
};
const TX = /^[A-Za-z0-9-]{16,64}$/;

/** What MADP does with one submission: { action, reason?, points?, transactionId? }. */
export async function adminAct(origin, id, body = {}, actor, now = new Date()) {
    const action = String(body.action || "");
    if (action === "credit") return credit(origin, id, body, now);
    const move = Object.hasOwn(MOVES, action) ? MOVES[action] : null;
    if (!move) bad(`action is ${Object.keys(MOVES).join(", ")} or credit`);
    const [from, to] = move;
    const r = await find(origin, id);
    if (!from.includes(r.status)) throw new AdminError("bad_transition", `This submission is ${r.status.replace(/_/g, " ")}; ${action} is not possible`, 409);
    const set = { status: to };
    if (action !== "check") Object.assign(set, { reason: reasonOf(body), decidedAt: now, decidedBy: String(actor || "madp").slice(0, 120) });
    if (action === "approve") {
        set.finalPoints = whole(body.points, "points");
        if (!TX.test(String(body.transactionId || ""))) bad("transactionId is missing");
        if (r.txId && r.txId !== body.transactionId) throw new AdminError("other_transaction", "This submission already has another transaction id", 409);
        set.txId = body.transactionId;
    }
    let after;
    try {
        after = await SocialReward.findOneAndUpdate(
            { _id: r._id, status: r.status, submittedAt: r.submittedAt },
            { $set: set, $push: { log: { status: to, at: now } }, ...(action === "reject" ? { $unset: { liveLink: "", onceKey: "" } } : {}) },
            { new: true },
        ).lean();
    } catch (e) {
        if (e?.code === 11000) throw new AdminError("other_transaction", "This transaction id belongs to another submission", 409);
        throw e;
    }
    if (!after) throw new AdminError("conflict", "Someone else changed this submission; reload it", 409);
    return { id: String(r._id), member: String(r.user), before: { status: r.status }, after: { status: to }, points: after.finalPoints ?? after.points, transactionId: after.txId || null, credited: false };
}

/** Adds the approved points to the member's balance, once per transaction id. Safe to send again. */
async function credit(origin, id, body, now) {
    const r = await find(origin, id);
    const answer = (credited) => ({ id: String(r._id), member: String(r.user), before: { status: r.status }, after: { status: "credited" }, points: r.finalPoints, transactionId: r.txId, credited });
    if (!r.txId || r.txId !== body.transactionId) throw new AdminError("other_transaction", "This is not the transaction id of this submission", 409);
    if (r.status === "credited") return answer(false);
    if (!["approved", "reward_processing"].includes(r.status)) throw new AdminError("bad_transition", "Only an approved submission can be credited", 409);
    if (now < r.dueAt) throw new AdminError("too_early", "The waiting days are not over yet", 409);
    if (body.points !== r.finalPoints) throw new AdminError("other_points", "The points are not the approved ones", 409);
    const { q } = await audienceQuery(origin, {});
    if (!(await User.exists({ ...q, _id: r.user }))) throw new AdminError("member_inactive", "This member's account is not active", 409);
    // reward_processing is taken over by a repeated call when the first one stopped half-way; the ledger refuses a second line
    const moved = await SocialReward.updateOne({ _id: r._id, status: r.status }, { $set: { status: "reward_processing" }, ...(r.status === "approved" ? { $push: { log: { status: "reward_processing", at: now } } } : {}) });
    if (!moved.matchedCount) throw new AdminError("conflict", "This submission is being changed; try again", 409);
    const added = await creditPoints({ origin, user: r.user, submission: r._id, txId: r.txId, points: r.finalPoints, title: `Social media reward: ${r.activity} on ${r.platform}` });
    await SocialReward.updateOne({ _id: r._id, status: "reward_processing" }, { $set: { status: "credited", creditedAt: now }, $push: { log: { status: "credited", at: now } } });
    return answer(added);
}
