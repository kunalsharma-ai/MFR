// SampConnect inside the member dashboards (MADP Panel API Contract 1.21.0, admin.connect; approved by Kunal on
// 28 Dec 2026).
//
// MADP is in charge: it makes the accounts, decides who may use SampConnect and switches it on here. This panel
//   - shows one SampConnect entry to the member types MADP chose, and opens it for the signed-in member with a one-use address
//     asked from SampConnect by this server (the key never reaches the browser, and no name or e-mail is sent),
//   - tells members about it and records their "No thanks" (T2O and MFR; on a `join` panel nobody is listed unasked),
//   - shows the SampConnect Terms at sign-up and passes on when the member agreed (samTerms.js),
//   - tells the dashboard what is new there, also while it is closed (connectWorker.js),
//   - asks a teen's parent, once the teen presses the button: one e-mail, one page with the SampConnect Terms, a tick and a yes
//     (Kunal, 30 Dec 2026). Without it nothing opens, and with it the teen is not asked about the Terms again. Since
//     2 Jan 2027 the team can send the same e-mail from MADP, for parents who gave their permission for the panel before, a
//     new parent finds the same page right after the consent form (parentLink), and the page also offers the parents
//     SampConnect of their own.
// Who may use it is MADP's decision (SampConnect Access & Eligibility Management): by country, member type, a mix of the two,
// and single members. `allowed` below is that decision; every route here asks it, so a member without access finds no menu,
// no bell and no way in by the address either. Their panel account is not touched.
// Teens are off until MADP switches a teen type on by name (Kunal, 29 Dec 2026). While they are off nothing here mentions
// SampConnect to them; an older MADP, which sends no `access`, can't switch them on.
// MADP reads the answers' dates from /admin/connect/members.
// The same file is used by the T2O, MFR and MHO backends; only connectPanel.js differs.
import crypto from "crypto";
import mongoose from "mongoose";
import { ConnectAnswer, ConnectSetting, User } from "../model/index.js";
import { AdminError } from "../admin/http.js";
import { maskEmail } from "../admin/mask.js";
import { SAM_CONSENT_LABEL, SAM_TERMS, SAM_TERMS_TITLE, SAM_TERMS_VERSION } from "./samTerms.js";
import { BRAND, accountOf, guardianAgreed, parentOf, sendMail } from "./connectPanel.js";
import { countryOf } from "./eventThemes.js";
import { newsOut, newsSetting } from "./panelNews.js";

const DAY = 24 * 60 * 60 * 1000;
export const SECTIONS = ["messages", "network", "community-posts", "jobs", "my-space", "my-calendar", "my-journey", "streaks-rewards", "avatar-studio", "celebration", "insights", "games", "brain-arena", "learning-hub", "knowledge-hub", "discovery-hub"];
const ASK = { everyDays: 1, max: 5, validDays: 14 }; // a teen may ask once a day, five times; a yes works for 14 days
const TEAM = { gapDays: 7, max: 3, atOnce: 50 }; // the team's e-mails from MADP: three in all, a week after any earlier one
const CONSENT_VERSION = "connect-teen-2026-12-30";
const NOTICE = Object.freeze({
    title: "New: SampConnect, your digital space",
    message: "Meet people, write to your connections, play games and keep your streak. Everyone on SampConnect, also people from outside this site, can find you by your name, photo and city. They never see your e-mail, phone, surveys or answers.",
});

// not a 502-504: the sites take those for their own server being down
const NOT_THERE = 424;

const low = (v) => String(v ?? "").trim().toLowerCase();
const oid = (v) => new mongoose.Types.ObjectId(String(v));
const isId = (v) => /^[a-f0-9]{24}$/i.test(String(v || ""));
const isTeen = (category) => low(category).includes("minor");
const iso = (d) => (d ? new Date(d).toISOString() : null);
const hash = (v) => crypto.createHash("sha256").update(String(v)).digest("hex");

/** A problem the member can understand, said in plain words. */
export class ConnectError extends Error {
    constructor(message, status = 409, code = "") { super(message); this.status = status; this.code = code; }
}

/* ------------------------------------------------------------------------------------------------ the key */
const box = () => {
    const secret = process.env.CHANNEL_SECRETS_KEY || process.env.JWT_SECRET;
    if (!secret) throw new Error("JWT_SECRET is not set");
    return crypto.createHash("sha256").update(`connect:${secret}`).digest();
};
function seal(text) {
    const iv = crypto.randomBytes(12);
    const c = crypto.createCipheriv("aes-256-gcm", box(), iv);
    const body = Buffer.concat([c.update(text, "utf8"), c.final()]);
    return ["v1", iv, c.getAuthTag(), body].map((p) => (typeof p === "string" ? p : p.toString("base64url"))).join(".");
}
function unseal(sealed) {
    try {
        const [v, iv, tag, body] = String(sealed || "").split(".");
        if (v !== "v1") return null;
        const d = crypto.createDecipheriv("aes-256-gcm", box(), Buffer.from(iv, "base64url"));
        d.setAuthTag(Buffer.from(tag, "base64url"));
        return Buffer.concat([d.update(Buffer.from(body, "base64url")), d.final()]).toString("utf8");
    } catch {
        return null; // the server's secret changed: MADP must send the key again
    }
}

/* ------------------------------------------------------------------------------------------------ MADP's side */
const settingOf = (origin) => ConnectSetting.findOne({ origin }).select("+key").lean();

export async function adminSettings(origin) {
    const s = (await settingOf(origin)) || {};
    const count = (q) => ConnectAnswer.countDocuments({ origin, ...q });
    const [noticed, optedOut, guardianYes, guardianNo] = await Promise.all([
        count({ noticeAt: { $ne: null } }),
        count({ optedOutAt: { $ne: null } }),
        count({ guardianConsentAt: { $ne: null }, guardianDeclinedAt: null }),
        count({ guardianDeclinedAt: { $ne: null } }),
    ]);
    return {
        live: s.live === true,
        url: s.url || "",
        keySet: Boolean(unseal(s.key)),
        listing: s.listing || "join",
        noticeDays: s.noticeDays ?? 14,
        notice: s.notice || { ...NOTICE },
        categories: s.categories || [],
        access: s.access ? accessOut(s.access) : null,
        guardianMails: s.guardianMails === true,
        news: newsOut(s.news),
        counts: { noticed, optedOut, guardianYes, guardianNo },
        updatedBy: s.updatedBy || null,
        updatedAt: iso(s.changedAt),
        reason: s.reason || "",
    };
}

function addressOf(value) {
    let u;
    try { u = new URL(String(value || "")); } catch { throw new AdminError("validation", "Give the full address of SampConnect."); }
    const here = ["localhost", "127.0.0.1"].includes(u.hostname);
    if ((u.protocol !== "https:" && !(here && u.protocol === "http:")) || u.username || u.password)
        throw new AdminError("validation", "The address of SampConnect must start with https://.");
    return `${u.origin}${u.pathname.replace(/\/+$/, "")}`;
}

/* Who may use it, as MADP sends it. `types` are this panel's category values that may have it; the rules come in the order in which
   they are asked. A MADP from before 1.21.0 sends none: then the categories alone decide. */
function accessOf(v) {
    const bad = (m) => { throw new AdminError("validation", m); };
    const list = (x, max, ok, what) => (Array.isArray(x) && x.length <= max && x.every((i) => typeof i === "string" && ok.test(i)) ? [...new Set(x)] : bad(`access: ${what} is not right.`));
    const code = /^[A-Z]{2}$/, word = /^.{1,60}$/, id = /^[A-Za-z0-9_-]{1,128}$/;
    if (!v || typeof v !== "object" || Array.isArray(v)) bad("access must be an object.");
    if (!Array.isArray(v.rules) || v.rules.length > 200) bad("access: rules is not right.");
    if (typeof v.noCountry !== "boolean") bad("access: noCountry must be true or false.");
    return {
        types: list(v.types, 60, word, "types").map(low),
        countriesOff: list(v.countriesOff, 300, code, "countriesOff"),
        noCountry: v.noCountry,
        rules: v.rules.map((r) => {
            if (typeof r?.allow !== "boolean") bad("access: a rule needs allow.");
            return { allow: r.allow, countries: list(r.countries, 300, code, "a rule's countries"), categories: list(r.categories, 60, word, "a rule's categories").map(low) };
        }),
        on: list(v.members?.on ?? [], 20000, id, "members.on"),
        off: list(v.members?.off ?? [], 20000, id, "members.off"),
    };
}
const accessOut = ({ types, countriesOff, noCountry, rules, on, off }) => ({ types, countriesOff, noCountry, rules, members: { on: on.length, off: off.length } });

/** MADP's decision for one member. A teen only gets in by a teen type named in it, never by a wider rule or as one member. */
function allowed(s, user) {
    const category = low(user.category), a = s.access, teen = isTeen(category);
    if (!a) return !teen && (s.categories || []).includes(category);
    const me = String(user._id);
    if (a.off.includes(me) || !a.types.includes(category)) return false;
    if (a.on.includes(me) && !teen) return true;
    const country = countryOf(user);
    const rule = a.rules.find((r) => (!r.countries.length || r.countries.includes(country)) && (r.categories.length ? r.categories.includes(category) : !(teen && r.allow)));
    if (rule) return rule.allow;
    return (s.categories || []).includes(category) && (country ? !a.countriesOff.includes(country) : a.noCountry);
}

export async function adminSave(origin, body, actor) {
    const bad = (m) => { throw new AdminError("validation", m); };
    const before = await settingOf(origin);
    if (typeof body.live !== "boolean") bad("Say whether SampConnect is live.");
    if (!["join", "notice"].includes(body.listing)) bad("listing must be join or notice.");
    const noticeDays = Number(body.noticeDays);
    if (!Number.isInteger(noticeDays) || noticeDays < 0 || noticeDays > 90) bad("noticeDays must be between 0 and 90.");
    const title = String(body.notice?.title || "").trim(), message = String(body.notice?.message || "").trim();
    if (!title || title.length > 120 || !message || message.length > 1000) bad("Write the notice's title (up to 120) and message (up to 1000 characters).");
    if (!Array.isArray(body.categories) || body.categories.length > 60 || body.categories.some((c) => typeof c !== "string" || c.length > 60)) bad("categories must be a list of member types.");
    const reason = String(body.reason || "").trim();
    if (reason.length < 3 || reason.length > 500) bad("Write a reason (3 to 500 characters).");
    if (body.key !== undefined && (typeof body.key !== "string" || body.key.length < 20 || body.key.length > 300)) bad("That is not a SampConnect key.");
    const key = body.key ? seal(body.key) : before?.key;
    if (body.live && !unseal(key)) throw new AdminError("no_key", "SampConnect cannot be live without its key.");
    const url = body.url || body.live ? addressOf(body.url) : "";
    const access = body.access ? accessOf(body.access) : null;
    const news = newsSetting(body.news, before?.news); // new surveys and profiles, told in the bell and in SampConnect (panelNews.js)
    if (news === undefined) bad("news needs adults and teens, each true or false.");
    await ConnectSetting.updateOne(
        { origin },
        { $set: { live: body.live, url, ...(key ? { key } : {}), listing: body.listing, noticeDays, notice: { title, message }, categories: [...new Set(body.categories.map(low))].filter(Boolean).sort(), access, news, guardianMails: body.guardianMails === true, reason, updatedBy: String(actor || "MADP").slice(0, 120), changedAt: new Date() } },
        { upsert: true }
    );
    return adminSettings(origin);
}

/** The answers' dates, oldest change first. No names or contact details. */
export async function adminMembers(origin, { since, page, limit } = {}) {
    const from = since ? new Date(String(since)) : null;
    if (from && Number.isNaN(from.getTime())) throw new AdminError("validation", "since must be a date.");
    const pageSize = Math.min(500, Math.max(1, Number.parseInt(limit, 10) || 100));
    const at = Math.max(1, Number.parseInt(page, 10) || 1);
    const q = { origin, changedAt: from ? { $gte: from } : { $ne: null } };
    const [total, rows] = await Promise.all([
        ConnectAnswer.countDocuments(q),
        ConnectAnswer.find(q).sort({ changedAt: 1, _id: 1 }).skip((at - 1) * pageSize).limit(pageSize).lean(),
    ]);
    return {
        total, page: at, pageSize,
        items: rows.map((r) => ({ id: String(r.user), noticeAt: iso(r.noticeAt), optedOutAt: iso(r.optedOutAt), askedAt: iso(r.askedAt), guardianConsentAt: iso(r.guardianConsentAt), guardianDeclinedAt: iso(r.guardianDeclinedAt), parentJoinAt: iso(r.parentJoinAt), changedAt: iso(r.changedAt) })),
    };
}

/* ------------------------------------------------------------------------------------------------ the member */
// An admin looking at a member's dashboard is not that member: no SampConnect, no answer in their name.
const notAMember = (req) => !req.user?._id || req.user.isApp || Boolean(req.adminSession);
const answerOf = (req) => ConnectAnswer.findOne({ origin: req.origin, user: oid(req.user._id) }).lean();
const write = (req, set, more = {}) =>
    ConnectAnswer.updateOne({ origin: req.origin, user: oid(req.user._id) }, { $set: { ...set, changedAt: new Date() }, ...more }, { upsert: true });

// for this panel only, so not a change MADP has to read
const answered = (req, now) => ConnectAnswer.updateOne({ origin: req.origin, user: oid(req.user._id) }, { $set: { answeredAt: now } }, { upsert: true });

async function openTo(req) {
    if (notAMember(req)) return null;
    const s = await settingOf(req.origin);
    if (!s?.live || !s.url || !allowed(s, req.user) || !unseal(s.key)) return null;
    return s;
}
const yesOnce = (a) => Boolean(a?.guardianConsentAt) && !a.guardianDeclinedAt;
/** The parent's yes holds for the Terms they agreed to. After a new version they are asked again, like every member. */
const saidYes = (a) => yesOnce(a) && a.guardianTermsVersion === SAM_TERMS_VERSION;

/** GET /me/connect: whether the menu shows SampConnect, and what to show first. */
export async function stateFor(req) {
    const s = await openTo(req);
    if (!s) return { show: false };
    const a = await answerOf(req);
    if (isTeen(req.user.category)) {
        if (saidYes(a) && (await guardianAgreed(req))) return { show: true, teen: true, state: "open", notice: null };
        const parent = await parentOf(req);
        const wait = a?.askedAt ? a.askedAt.getTime() + ASK.everyDays * DAY > Date.now() : false;
        return {
            show: true, teen: true, state: "guardian", notice: null,
            guardian: { to: parent ? maskEmail(parent.email) : null, askedAt: iso(a?.askedAt), declined: Boolean(a?.guardianDeclinedAt), newTerms: yesOnce(a), canAsk: Boolean(parent) && s.guardianMails === true && !wait && (a?.asks || 0) < ASK.max && !a?.guardianDeclinedAt },
        };
    }
    // On a join panel it is an invitation: nobody is listed by it, so it has no days and no date is kept for it.
    const due = !a?.answeredAt && !a?.optedOutAt, join = s.listing !== "notice";
    return { show: true, teen: false, state: "open", optedOut: Boolean(a?.optedOutAt), notice: due ? { ...(s.notice || NOTICE), join, days: join ? 0 : s.noticeDays ?? 14, privacy: BRAND.privacy } : null };
}

/* ------------------------------------------------------------------------------------------------ the terms */
/**
 * GET /me/connect/terms: the SampConnect Terms, for the page after the panel's own agreement at sign-up. Not needed once
 * agreed to, for a teen (a parent decides), or while SampConnect is not open here: SampConnect itself asks everybody who
 * has not agreed, and lets nobody into the network before.
 */
export async function termsFor(req) {
    const s = await openTo(req);
    if (!s || isTeen(req.user.category) || (await answerOf(req))?.termsVersion === SAM_TERMS_VERSION) return { needed: false };
    return { needed: true, version: SAM_TERMS_VERSION, title: SAM_TERMS_TITLE, label: SAM_CONSENT_LABEL, sections: SAM_TERMS, privacy: BRAND.privacy };
}
async function agree(req, teen, now) {
    if (teen) throw new ConnectError("Your parent or guardian decides this.", 403, "guardian");
    // the box has to be ticked by the member, and for the text of today
    if (req.body?.accepted !== true) throw new ConnectError("Please tick the box to agree to the SampConnect Terms.", 400, "terms");
    if (req.body?.version !== SAM_TERMS_VERSION) throw new ConnectError("The terms have changed. Please read them again.", 409, "terms_changed");
    await ConnectAnswer.updateOne({ origin: req.origin, user: oid(req.user._id) }, { $set: { termsVersion: SAM_TERMS_VERSION, termsAt: now } }, { upsert: true });
    return { needed: false };
}

const LINK = /^\/app\?[\w=&%.:-]{0,590}$/; // what a notification was about: a chat, a request
/** POST /me/connect { action, section?, open?, startAgain?, version?, accepted? } */
export async function act(req) {
    const action = String(req.body?.action || "");
    const s = await openTo(req);
    if (!s) throw new ConnectError("SampConnect isn't open for you yet.", 404, "closed");
    const teen = isTeen(req.user.category);
    const a = await answerOf(req);
    const now = new Date();

    if (["seen", "ok", "no"].includes(action)) {
        if (teen) throw new ConnectError("Your parent or guardian decides this.", 403, "guardian");
        // a join panel shows an invitation, not the notice, so a notice date would be untrue: only the answer is kept
        if (s.listing !== "notice" && action !== "no") {
            if (action === "ok") await answered(req, now);
            return stateFor(req);
        }
        const first = a?.noticeAt ? {} : { noticeAt: now };
        if (action === "seen") { if (!a?.noticeAt) await write(req, first); }
        else await write(req, { ...first, answeredAt: now, ...(action === "no" ? { optedOutAt: now } : {}) });
        return stateFor(req);
    }
    if (action === "terms") return agree(req, teen, now);
    if (action === "ask") return askParent(req, s, a, teen);
    if (action === "open") {
        if (teen && !(saidYes(a) && (await guardianAgreed(req)))) throw new ConnectError("Your parent or guardian needs to say yes first.", 403, "guardian");
        const section = SECTIONS.includes(req.body?.section) ? req.body.section : undefined;
        waiting.delete(newsKey(req)); // read there in a moment, so the bell asks again afterwards
        if (!teen && s.listing !== "notice" && !a?.answeredAt) await answered(req, now); // no invitation for who came by themselves
        return launch(s, {
            externalUserId: String(req.user._id),
            ...(section ? { section } : {}),
            ...(LINK.test(req.body?.open) ? { open: req.body.open } : {}),
            // for a teen it is the parent who agreed; that never counts for the grown-up member later
            ...(teen ? { terms: { version: a.guardianTermsVersion, acceptedAt: iso(a.guardianConsentAt) } } : a?.termsAt ? { terms: { version: a.termsVersion, acceptedAt: iso(a.termsAt) } } : {}),
            ...(req.body?.startAgain === true ? { startAgain: true } : {}),
        });
    }
    throw new ConnectError("Unknown action.", 400);
}

async function launch(s, what) {
    let status, body;
    try {
        const r = await fetch(`${s.url}/api/v1/panel-network/launch`, {
            method: "POST",
            headers: { "content-type": "application/json", authorization: `Bearer ${unseal(s.key)}` },
            body: JSON.stringify(what),
            redirect: "error", // the key goes to this address only
            signal: AbortSignal.timeout(10_000),
        });
        status = r.status;
        body = await r.json().catch(() => null);
    } catch {
        throw new ConnectError("SampConnect can't be reached right now. Please try again in a moment.", NOT_THERE, "unreachable");
    }
    if (status === 200 || status === 201) {
        const url = (body?.data ?? body)?.url;
        if (/^https:\/\//.test(url) || /^http:\/\/(localhost|127\.0\.0\.1)[:/]/.test(url)) return { url };
    }
    const why = body?.error?.details?.reason ?? body?.error?.reason;
    if (status === 404 && why === "held") throw new ConnectError("Your profile is missing something SampConnect needs first, such as your date of birth. Please check your profile, or write to our support team.", 409, "held");
    if (status === 404 && why === "left_out") throw new ConnectError("SampConnect isn't open for your kind of account yet. We will tell you when it is.", 409, "closed");
    if (status === 404) throw new ConnectError("We are making your SampConnect space right now. It opens by itself, usually in less than a minute.", 409, "preparing");
    if (status === 403 && why === "guardian") throw new ConnectError("We are passing on your parent's yes. It opens by itself, usually in less than a minute.", 409, "preparing");
    if (status === 403 && why === "suspended") throw new ConnectError("Your SampConnect access is paused. Please contact support.", 403, "suspended");
    if (status === 403 && why === "deleted") throw new ConnectError("You deleted your SampConnect account. You can start again with a new, empty one whenever you like.", 409, "deleted");
    if (status === 403) throw new ConnectError("SampConnect is closed right now. Please come back later.", 403, "closed");
    console.error("connect launch answered", status, body?.error?.code || "");
    throw new ConnectError("SampConnect can't be opened right now. Please try again in a moment.", NOT_THERE, "unreachable");
}

/* ------------------------------------------------------------------------------------------------ the bell */
// What waits in SampConnect while the member is on the dashboard: how many of which kind, when, and who
// the newest one is from, for the card that pops up. Never what somebody wrote. The member's settings in SampConnect decide
// whether something pops up and how it sounds. Each member is asked for at most once in 15 seconds, and nobody for a while
// after it could not answer.
const NEWS = { every: 15_000, fresh: 2_000, rest: 60_000, max: 5000, kinds: ["messages", "requests", "connected", "updates", "support"] };
const waiting = new Map();
const newsKey = (req) => `${req.origin}:${req.user._id}`;
const pausedUntil = new Map(); // SampConnect's address -> time

/** GET /me/connect/news: { items: [{ kind, count, at, alert }] }. ?fresh=1: a notification has just come. Never an error: a bell without SampConnect is still a bell. */
export async function newsFor(req) {
    const s = await openTo(req);
    if (!s || (isTeen(req.user.category) && !(saidYes(await answerOf(req)) && (await guardianAgreed(req))))) return { items: [] };
    const key = newsKey(req), now = Date.now();
    const had = waiting.get(key);
    if (had && now - had.at < (req.query?.fresh ? NEWS.fresh : NEWS.every)) return had.news;
    if ((pausedUntil.get(s.url) || 0) > now) return { items: [] };
    const news = askNews(s, String(req.user._id));
    waiting.delete(key);
    waiting.set(key, { at: now, news });
    if (waiting.size > NEWS.max) waiting.delete(waiting.keys().next().value); // the oldest
    return news;
}
/** Only what the card needs, and pictures and sounds only from SampConnect itself. */
function alertOf(a, from) {
    if (!a || Number.isNaN(Date.parse(a.at))) return null;
    const own = (v) => { try { return typeof v === "string" && v.length < 600 && new URL(v).origin === new URL(from).origin ? v : null; } catch { return null; } };
    const volume = Number(a.volume), seconds = Number(a.seconds);
    return {
        at: iso(a.at),
        name: typeof a.name === "string" && a.name.trim() ? a.name.trim().slice(0, 120) : null,
        // what happened, as SampConnect says it: never what somebody wrote
        ...(typeof a.text === "string" && a.text.trim() ? { text: a.text.trim().slice(0, 120) } : {}),
        photo: own(a.photo),
        open: LINK.test(a.open) ? a.open : null,
        sound: own(a.sound),
        volume: Number.isFinite(volume) ? Math.min(100, Math.max(0, Math.round(volume))) : 60,
        seconds: a.seconds === null ? null : Number.isFinite(seconds) ? Math.min(60, Math.max(3, Math.round(seconds))) : 8,
    };
}
async function askNews(s, externalUserId) {
    try {
        const r = await fetch(`${s.url}/api/v1/panel-network/news`, {
            method: "POST",
            headers: { "content-type": "application/json", authorization: `Bearer ${unseal(s.key)}` },
            body: JSON.stringify({ externalUserId }),
            redirect: "error",
            signal: AbortSignal.timeout(4_000),
        });
        if (!r.ok) throw new Error(`answered ${r.status}`);
        const body = await r.json();
        const items = (body?.data ?? body)?.items;
        return {
            items: (Array.isArray(items) ? items : [])
                .filter((i) => NEWS.kinds.includes(i?.kind) && Number(i.count) > 0 && !Number.isNaN(Date.parse(i.at)))
                .map((i) => {
                    const alerts = (Array.isArray(i.alerts) ? i.alerts : []).slice(0, 5).map((a) => alertOf(a, s.url)).filter(Boolean);
                    return { kind: i.kind, count: Math.min(100, Math.floor(Number(i.count))), at: iso(i.at), alert: alertOf(i.alert, s.url), ...(alerts.length ? { alerts } : {}) };
                }),
        };
    } catch (e) {
        console.error("connect news:", e.message);
        pausedUntil.set(s.url, Date.now() + NEWS.rest);
        return { items: [] };
    }
}

/* ------------------------------------------------------------------------------------------------ the browser's notifications */
const NO_PUSH = { available: false, key: null, on: false };
/**
 * POST /me/connect/push { action: key | start | keep | stop, subscription?, endpoint?, browser? }: SampConnect sends the
 * notifications itself; this passes the browser's own address on. Stopping works also when SampConnect is closed here by now.
 */
export async function pushFor(req) {
    const b = req.body || {}, action = String(b.action || "");
    if (!["key", "start", "keep", "stop"].includes(action)) throw new ConnectError("Unknown action.", 400);
    let s = await openTo(req);
    if (action === "stop") { if (!notAMember(req)) s = await settingOf(req.origin); if (!s?.url || !unseal(s.key)) return NO_PUSH; }
    else if (!s || (isTeen(req.user.category) && !(saidYes(await answerOf(req)) && (await guardianAgreed(req))))) return NO_PUSH;
    const text = (v, max) => String(v ?? "").slice(0, max);
    const what = { action, externalUserId: String(req.user._id) };
    if (action === "stop") what.endpoint = text(b.endpoint, 1000);
    if (action === "start" || action === "keep") {
        what.browser = text(b.browser, 60);
        what.subscription = { endpoint: text(b.subscription?.endpoint, 1000), keys: { p256dh: text(b.subscription?.keys?.p256dh, 200), auth: text(b.subscription?.keys?.auth, 100) } };
    }
    try {
        const r = await fetch(`${s.url}/api/v1/panel-network/push`, {
            method: "POST",
            headers: { "content-type": "application/json", authorization: `Bearer ${unseal(s.key)}` },
            body: JSON.stringify(what),
            redirect: "error",
            signal: AbortSignal.timeout(6_000),
        });
        if (!r.ok) throw new Error(`answered ${r.status}`);
        const body = await r.json(), d = body?.data ?? body;
        return { available: d?.available === true, key: typeof d?.key === "string" ? d.key.slice(0, 200) : null, on: d?.on === true };
    } catch (e) {
        console.error("connect push:", e.message);
        throw new ConnectError("The notifications can't be changed right now. Please try again in a moment.", NOT_THERE, "unreachable");
    }
}

/** Express handler for /me/connect: ConnectErrors keep their own status, code and words. */
export const memberRoute = (work) => async (req, res) => {
    res.set("Cache-Control", "no-store");
    try {
        return res.json({ status: "success", message: "", data: await work(req) });
    } catch (e) {
        if (e instanceof ConnectError) return res.status(e.status).json({ status: "error", code: e.code, message: e.message, data: null });
        console.error("connect:", e.message);
        return res.status(500).json({ status: "error", code: "server", message: "Something went wrong. Please try again.", data: null });
    }
};

/* ------------------------------------------------------------------------------------------------ the parent */
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const firstOf = (u) => u?.name?.first || "Your teen";
const PROMISES = [
    "Games played against the computer, and a chat with our own support team.",
    "No messages, no friend requests and no calls. No other member can find or see your teen.",
    "SampConnect gets a first name and a member number. Never an e-mail, a phone number, survey answers or health information.",
    "You can change your answer to No at any time with the link in our e-mail.",
];

async function askParent(req, s, a, teen) {
    if (!teen) throw new ConnectError("This is only for teen members.", 400);
    const state = await stateFor(req);
    if (state.state === "open") return state;
    if (!state.guardian.canAsk) throw new ConnectError(state.guardian.declined ? "Your parent or guardian said no." : state.guardian.askedAt ? "We have already asked. Please wait for the answer." : "We can't ask your parent or guardian yet.", 409);
    const sent = await sendAsk(req, a, await parentOf(req), { gapDays: ASK.everyDays, count: "asks" });
    if (sent === "wait") throw new ConnectError("We have already asked. Please wait for the answer.", 409);
    if (sent !== "sent") throw new ConnectError("The e-mail could not be sent. Please try again later.", NOT_THERE);
    return stateFor(req);
}

/** A new link for the parent; the one before stops working. False when somebody was faster. */
async function newLink(req, a, gapDays, set = {}, more = {}) {
    const token = crypto.randomBytes(32).toString("base64url"), now = new Date();
    // Taking the turn first: two quick presses send one mail.
    const free = { origin: req.origin, user: oid(req.user._id), $or: [{ askedAt: null }, { askedAt: { $lte: new Date(now.getTime() - gapDays * DAY) } }] };
    let got;
    try { got = await ConnectAnswer.updateOne(free, { $set: { askedAt: now, tokenHash: hash(token), changedAt: now, ...set }, ...more }, { upsert: !a }); } catch (e) { if (e.code !== 11000) throw e; }
    return got && (got.modifiedCount || got.upsertedCount) ? `/api/v1/connect-parent?t=${token}` : null;
}

/** One e-mail to the parent of `req.user`: sent, wait or failed. `count` is the field that keeps how many went out. */
async function sendAsk(req, a, parent, { gapDays, count, team = false }) {
    const link = await newLink(req, a, gapDays, { linkMailed: true }, { $inc: { [count]: 1 } });
    if (!link) return "wait";
    const user = await User.findById(req.user._id).select("name").lean();
    const own = await joinFor(req, await settingOf(req.origin), parent);
    const subject = team ? `SampConnect for ${firstOf(user)}${own ? " and for you" : ""} on ${BRAND.name}` : `May ${firstOf(user)} use SampConnect on ${BRAND.name}?`;
    if (await sendMail(req, parent.email, subject, mail(parent, user, `https://${req.origin}${link}`, { team, own }))) return "sent";
    await ConnectAnswer.updateOne({ origin: req.origin, user: oid(req.user._id) }, { $unset: { askedAt: 1, tokenHash: 1 }, $inc: { [count]: -1 } });
    return "failed";
}

/**
 * POST /admin/connect/guardian-mails (contract 1.26.0): the team asks the parents of these teens from MADP. Every teen gets
 * one result; with dryRun nothing is sent and who can be asked is `ready`. Who answered is never asked again.
 */
export async function adminAskParents(origin, body = {}) {
    const ids = body.members;
    if (!Array.isArray(ids) || !ids.length || ids.length > TEAM.atOnce || !ids.every(isId)) throw new AdminError("validation", `members must be 1 to ${TEAM.atOnce} member ids.`);
    if (typeof body.dryRun !== "boolean") throw new AdminError("validation", "dryRun must be true or false.");
    const reason = String(body.reason || "").trim();
    if (!body.dryRun && (reason.length < 3 || reason.length > 500)) throw new AdminError("validation", "Write a reason (3 to 500 characters).");
    const s = await settingOf(origin);
    const open = Boolean(s?.live && s.url && s.guardianMails === true && unseal(s.key));
    const one = async (id) => {
        const user = await User.findOne({ _id: oid(id), origin, isDeleted: { $ne: true } }).lean();
        if (!user || !isTeen(user.category)) return "unknown";
        if (!open || !allowed(s, user)) return "closed";
        const req = { origin, user };
        if (!(await guardianAgreed(req))) return "no_permission";
        const a = await answerOf(req);
        if (a?.guardianDeclinedAt) return "no";
        if (saidYes(a)) return "yes";
        const parent = await parentOf(req);
        if (!parent) return "no_parent";
        if ((a?.teamAsks || 0) >= TEAM.max) return "limit";
        if (a?.askedAt && a.askedAt.getTime() > Date.now() - TEAM.gapDays * DAY) return "wait";
        return body.dryRun ? "ready" : sendAsk(req, a, parent, { gapDays: TEAM.gapDays, count: "teamAsks", team: true });
    };
    const todo = [...new Set(ids)], items = [];
    // five at a time, so fifty mails fit in one call
    await Promise.all(Array.from({ length: 5 }, async () => {
        for (let id = todo.shift(); id; id = todo.shift()) {
            let result = "failed";
            try { result = await one(id); } catch (e) { console.error("connect guardian mail:", e.message); }
            items.push({ id, result });
        }
    }));
    const sample = body.dryRun ? { subject: `SampConnect for Tara and for you on ${BRAND.name}`, html: mail({ name: "Asha" }, { name: { first: "Tara" } }, "#", { team: true, own: { member: false } }) } : null;
    return { dryRun: body.dryRun, items, ...(sample ? { sample } : {}) };
}

/**
 * For a parent who has just given the panel's own consent: the address of the page with the two SampConnect questions, or
 * null while SampConnect is not open to this teen. So no e-mail has to ask them. Never stands in the way of the consent.
 */
export async function parentLink(origin, userId) {
    try {
        const user = await User.findOne({ _id: oid(userId), origin, isDeleted: { $ne: true } }).lean();
        const s = await settingOf(origin);
        if (!user || !isTeen(user.category) || !s?.live || !s.url || !unseal(s.key) || !allowed(s, user)) return null;
        const req = { origin, user }, a = await answerOf(req);
        if (saidYes(a) || a?.guardianDeclinedAt) return null;
        return await newLink(req, a, 0, { linkMailed: false });
    } catch (e) {
        console.error("connect parent link:", e.message);
        return null;
    }
}

/** SampConnect for the parent themselves: where they open it, or create the account it needs. Null while it is closed to them. */
async function joinFor(req, s, parent) {
    if (!parent || !s?.live || !s.url || !unseal(s.key)) return null;
    const own = await accountOf(req.origin, parent.email);
    if (own) return !isTeen(own.category) && allowed(s, own) ? { member: true, to: BRAND.page.split(/[?&]o=/)[0] } : null;
    return (s.access ? s.access.types : s.categories || []).some((c) => !isTeen(c)) ? { member: false, to: BRAND.signUp } : null;
}

const mailShell = (inside) => `<!doctype html><html lang="en"><body style="margin:0;background:#f3f5fa;font-family:Arial,sans-serif;color:#1c2333">
<div style="max-width:560px;margin:0 auto;padding:28px 16px"><div style="background:#ffffff;border-radius:14px;padding:28px">
<p style="margin:0 0 18px;font-weight:bold;font-size:17px;color:${BRAND.color}"><img src="${esc(BRAND.logo())}" width="40" height="40" alt="" style="width:40px;height:40px;vertical-align:middle;border:0;margin-right:10px">${esc(BRAND.name)}</p>
${inside}
</div></div></body></html>`;
const mailButton = (to, text) => `<p style="margin:24px 0"><a href="${esc(to)}" style="background:${BRAND.color};color:#ffffff;text-decoration:none;padding:13px 22px;border-radius:9px;display:inline-block">${esc(text)}</a></p>`;
const mail = (parent, user, link, { team, own }) => mailShell(`<h1 style="font-size:22px;margin:0 0 14px">May ${esc(firstOf(user))} use SampConnect?</h1>
<p style="line-height:1.6">Hello${parent.name ? ` ${esc(parent.name)}` : ""}, ${team
    ? `you gave ${esc(firstOf(user))} your permission for ${esc(BRAND.name)}. Our dashboard now also has SampConnect, an activity space. For ${esc(firstOf(user))} it stays closed until you agree to its Terms.`
    : `${esc(firstOf(user))} would like to open SampConnect, the activity space in our dashboard. It stays closed until you agree to its Terms.`}</p>
<ul style="line-height:1.6;padding-left:20px">${PROMISES.map((p) => `<li>${esc(p)}</li>`).join("")}</ul>
${own ? `<div style="background:#f3f5fa;border-radius:12px;padding:16px 18px;margin:20px 0"><p style="margin:0 0 6px;font-weight:bold">And SampConnect for you?</p><p style="margin:0;line-height:1.6">You can join it yourself too. It is a question of its own on the same page, and your answer changes nothing for ${esc(firstOf(user))}.</p></div>` : ""}
${mailButton(link, "Read the Terms and answer")}
<p style="line-height:1.6">It takes about two minutes. ${own && !own.member ? `Your answer for ${esc(firstOf(user))} needs no account and no password.` : "You need no account and no password."}</p>
<p style="line-height:1.6;font-size:13px;color:#5a6275">A yes can be given for ${ASK.validDays} days. Please don't forward this e-mail: the link answers in your name.</p>`);

/** After a yes on a page no e-mail led to: the parent needs the link that takes it back. */
const receipt = (parent, user, link) => mailShell(`<h1 style="font-size:22px;margin:0 0 14px">You said yes to SampConnect</h1>
<p style="line-height:1.6">Hello${parent.name ? ` ${esc(parent.name)}` : ""}, you agreed to the SampConnect Terms for ${esc(firstOf(user))} on ${esc(new Date().toISOString().slice(0, 10))}. There is nothing more to do.</p>
<p style="line-height:1.6">Please keep this e-mail. With its link you can read the Terms again and change your answer to No at any time.</p>
${mailButton(link, "See or change my answer")}
<p style="line-height:1.6;font-size:13px;color:#5a6275">Please don't forward this e-mail: the link answers in your name.</p>`);

const page = (title, body) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title>
<style>:root{color-scheme:light dark}body{margin:0;font:16px/1.6 system-ui,sans-serif;background:light-dark(#f3f5fa,#12151d);color:light-dark(#1c2333,#e9ecf5)}main{max-width:560px;margin:6vh auto;padding:28px;background:light-dark(#fff,#1b202c);border-radius:16px}h1{font-size:1.5rem;line-height:1.3}b.brand{color:light-dark(${BRAND.color},${BRAND.light})}li{margin:.4em 0}form{display:flex;gap:12px;flex-wrap:wrap;margin-top:24px}button{font:inherit;font-weight:600;padding:12px 24px;min-height:44px;border-radius:10px;cursor:pointer;border:1px solid ${BRAND.color}}button.yes{background:${BRAND.color};color:#fff}button.no{background:transparent;color:inherit}label{display:flex;gap:12px;align-items:flex-start;flex-basis:100%;cursor:pointer}label input{width:22px;height:22px;flex:none;margin:2px 0 0;accent-color:light-dark(${BRAND.color},${BRAND.light})}.own{margin-top:28px;padding:20px;border-radius:14px;background:light-dark(#f3f5fa,#12151d)}.own h2{margin:0;font-size:1.15rem}.own p{margin:.5em 0 0}.own form{margin-top:16px}details{margin-top:20px;border:1px solid light-dark(#d5dae6,#39415a);border-radius:12px}summary{cursor:pointer;font-weight:600;padding:14px 16px}details>:not(summary){margin-left:16px;margin-right:16px}h2{font-size:1rem;margin:18px 0 0}.guide{border:0;border-radius:14px;background:light-dark(#f3f5fa,#12151d)}.guide summary{display:flex;align-items:center;gap:10px;min-height:44px;box-sizing:border-box}.guide .i{display:inline-grid;place-items:center;width:26px;height:26px;border-radius:50%;background:${BRAND.color};color:#fff;font:italic 700 15px/1 Georgia,serif}.guide[open]{padding-bottom:16px}.guide .grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:12px;margin:0 16px}.guide section{padding:14px 16px;border-radius:12px;background:light-dark(#fff,#1b202c);border-top:4px solid var(--c);font-size:.94rem}.guide section h2{margin:0;color:light-dark(var(--c),inherit)}.guide section p,.guide section ol{margin:.4em 0 0}.guide section ol{padding-left:1.2em}input:focus-visible,summary:focus-visible,button:focus-visible{outline:3px solid light-dark(#1c2333,#fff);outline-offset:2px}</style></head>
<body><main><b class="brand">${esc(BRAND.name)}</b>${body}</main></body></html>`;

const termsText = `<details><summary>${esc(SAM_TERMS_TITLE)}</summary>${SAM_TERMS.map((t) => `<h2>${esc(t.title)}</h2><ul>${t.points.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>`).join("")}<p>Version ${esc(SAM_TERMS_VERSION)}</p></details>`;

/** "How this works" for the parent: what, why, how and where, open only when they ask for it. Plain HTML, no script. */
const GUIDE = [
    ["#7c3aed", "What is it?", ["SampConnect is the activity space inside our dashboard. Teens get a small part of it: games against the computer and a chat with our own support team."]],
    ["#b45309", "Why do you ask me?", ["Your teen is under 18, so only a parent or guardian can agree to the Terms. Without your yes it stays closed."]],
    ["#047857", "How do I answer?", ["Read the Terms.", "Tick the box and press “Yes, allow it”, or press “No”.", "Changed your mind? Open the link in our e-mail again and press “Change to No”."]],
    ["#0369a1", "Where will my teen find it?", [`In the menu of their own ${BRAND.name} dashboard, a few minutes after your yes. Nothing has to be installed.`]],
];
const guide = `<details class="guide"><summary><span class="i" aria-hidden="true">i</span>How this works</summary><div class="grid">${GUIDE.map(([c, h, xs]) => `<section style="--c:${c}"><h2>${esc(h)}</h2>${xs.length > 1 ? `<ol>${xs.map((x) => `<li>${esc(x)}</li>`).join("")}</ol>` : `<p>${esc(xs[0])}</p>`}</section>`).join("")}</div></details>`;

/** GET shows the question; only the POST behind the buttons answers it, because mail scanners open links. */
export async function parentPage(req, res) {
    res.set({ "Cache-Control": "no-store", "Referrer-Policy": "no-referrer", "X-Robots-Tag": "noindex", "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'" });
    let own = ""; // SampConnect for the parent themselves, below whatever the page says about the teen
    const show = (status, title, body) => res.status(status).type("html").send(page(title, `<h1>${esc(title)}</h1>${body}${own}`));
    try {
        const token = String((req.method === "POST" ? req.body?.t : req.query?.t) || "");
        const a = /^[\w-]{43}$/.test(token) ? await ConnectAnswer.findOne({ origin: req.origin, tokenHash: hash(token) }).lean() : null;
        const user = a && (await User.findOne({ _id: a.user, isDeleted: { $ne: true } }).lean());
        if (!user) return show(404, "This link doesn't work any more", "<p>If your teen asked again, please use the newest e-mail.</p>");
        const name = firstOf(user);
        const late = a.askedAt.getTime() + ASK.validDays * DAY < Date.now();
        const before = yesOnce(a), yes = saidYes(a), no = Boolean(a.guardianDeclinedAt);
        const hidden = `<input type="hidden" name="t" value="${esc(token)}"><input type="hidden" name="v" value="${esc(SAM_TERMS_VERSION)}">`;
        const noForm = `<form method="post" action="/api/v1/connect-parent">${hidden}<button class="no" name="answer" value="no">${before ? "Change to No" : "No"}</button></form>`;
        const question = (status, title, first) => show(status, title, `${first}<ul>${PROMISES.map((p) => `<li>${esc(p)}</li>`).join("")}</ul>${guide}${termsText}<form method="post" action="/api/v1/connect-parent">${hidden}<label><input type="checkbox" name="agree" value="1" required> <span>I am the parent or guardian of ${esc(name)}. I have read the SampConnect Terms and Conditions and agree to them for ${esc(name)}.</span></label><button class="yes" name="answer" value="yes">Yes, allow it</button><button class="no" name="answer" value="no" formnovalidate>${before ? "Change to No" : "No"}</button></form>`);
        const answer = req.method === "POST" ? String(req.body?.answer || "") : "";
        const s = await settingOf(req.origin);
        const teen = { origin: req.origin, user }, parent = await parentOf(teen), join = await joinFor(teen, s, parent);
        if (join) own = `<section class="own"><h2>SampConnect for you (optional)</h2><p>${join.member ? "You can use SampConnect with your own account too." : `You can join SampConnect yourself too. You need your own free ${esc(BRAND.name)} account for it.`} With it you meet people, write to your connections and play games. It is a choice of its own: it changes nothing for ${esc(name)}, and your two accounts stay separate.</p><form method="post" action="/api/v1/connect-parent">${hidden}<button class="no" name="answer" value="join">${join.member ? "Open my SampConnect" : "Create my free account"}</button></form></section>`;
        if (answer === "join") {
            if (!join) return show(410, "SampConnect is not open for you right now", "<p>Nothing was changed. Please try again later.</p>");
            const at = new Date();
            await ConnectAnswer.updateOne({ _id: a._id }, { $set: { parentJoinAt: at, changedAt: at } });
            return res.redirect(303, join.to);
        }
        // switched off for teens in the meantime: a yes would open nothing, a no always counts
        if (answer !== "no" && !(s?.live && allowed(s, user))) return show(410, "There is nothing to answer right now", `<p>SampConnect is not open for ${esc(name)}, so you don't need to do anything.${before ? " You said yes before. You can still change that." : ""}</p>${before ? noForm : ""}`);
        const now = new Date();
        if (answer === "no") {
            await ConnectAnswer.updateOne({ _id: a._id }, { $set: { guardianDeclinedAt: now, guardianVersion: CONSENT_VERSION, changedAt: now } });
            return show(200, "You said no.", `<p>SampConnect stays closed for ${esc(name)}. Nothing else changes.</p>`);
        }
        if (yes) return show(200, `${name} may use SampConnect`, `<p>You agreed to the Terms and said yes. You can change this at any time.</p>${termsText}${noForm}`);
        if (late) return show(410, "This link is too old for a yes", `<p>${esc(name)} can ask you again from the dashboard. SampConnect stays closed until you say yes.</p>${before ? noForm : ""}`);
        if (answer === "yes") {
            // the box has to be ticked, and for the text of today
            if (req.body?.v !== SAM_TERMS_VERSION) return question(409, "The Terms have changed", "<p>Please read them once more before you answer. This is what your teen gets:</p>");
            if (req.body?.agree !== "1") return question(400, "Please tick the box first", "<p>We need your agreement to the Terms before SampConnect can open. This is what your teen gets:</p>");
            await ConnectAnswer.updateOne({ _id: a._id }, { $set: { guardianConsentAt: now, guardianTermsVersion: SAM_TERMS_VERSION, guardianVersion: CONSENT_VERSION, changedAt: now, asks: 0, teamAsks: 0 }, $unset: { guardianDeclinedAt: 1 } });
            if (a.linkMailed === false && parent) await sendMail(teen, parent.email, `Your yes to SampConnect for ${name}`, receipt(parent, user, `https://${req.origin}/api/v1/connect-parent?t=${token}`));
            return show(200, "Thank you. You said yes.", `<p>${esc(name)} can open SampConnect in a few minutes. Keep our e-mail${a.linkMailed === false ? ", which is on its way" : ""}: its link lets you change this to No at any time.</p>`);
        }
        const first = no ? "<p>You said no. You can still change it. This is what your teen gets:</p>" : before ? "<p>You said yes before. The Terms have changed since then, so we ask you once more. This is what your teen gets:</p>" : "<p>SampConnect is the activity space in our dashboard. For teens it is limited:</p>";
        return question(200, no ? `SampConnect is closed for ${name}` : `May ${name} use SampConnect?`, first);
    } catch (e) {
        console.error("connect parent page:", e.message);
        return show(500, "Something went wrong", "<p>Please try the link again in a moment.</p>");
    }
}

/** Deleting an account for good also deletes its answers. */
export const forget = (origin, user) => (isId(user) ? ConnectAnswer.deleteMany({ origin, user: oid(user) }) : null);
