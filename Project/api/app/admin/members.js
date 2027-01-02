// Members module of the super admin console (spec module 1), for one brand at a time (req.adminOrigin).
import mongoose from "mongoose";
import { User, Response, Answers, Option, Redemption, SupportTicket, TeenRegistration, Category, SegmentChange, Tombstone, PartnerSurvey, ProfilePrompt, EventThemePref } from "../model/index.js";
import { entries as ledgerEntries, balances } from "../engagement/ledger.js";
import { memberType } from "../engagement/http.js";
import * as Marketing from "../engagement/marketing.js";
import { maskEmail, maskPhone, birthYear, ageYears } from "./mask.js";
import { forget as forgetSocialRewards } from "../member/socialRewards.js";
import { forget as forgetConnect } from "../member/connect.js";
import { forget as forgetMails } from "../member/sentMail.js";
import { AdminError } from "./http.js";
import { parsePhoneNumberFromString } from "libphonenumber-js";
import { takenBy, mailKey, phoneKey } from "../utils/signupGuard.js";
import { deviceView, deviceFilter } from "../member/device.js";

export const PAGE_SIZE = 50;
export const GENDERS = ["Male", "Female", "Other"];
export const STATUSES = ["active", "suspended", "banned", "archived", "closed", "deleted"];
/** A deleted member can be restored for this many days (contract 1.3.0, admin.members.delete). */
export const RESTORE_DAYS = 30;
const DAY = 864e5;
const oid = (v) => new mongoose.Types.ObjectId(String(v));
const isId = (v) => /^[a-f0-9]{24}$/i.test(String(v || ""));
const escape = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const statusOf = (u) => u.memberStatus || "active";

/**
 * List row. E-mail and phone are masked unless `full` is set: MADP sets it only for admins who hold pii.view and logs
 * every such read (Kunal, 30 Nov 2026: admins with that permission see the full e-mail and phone).
 */
export function row(u, full = false) {
    const a0 = u.address?.[0] || {};
    return {
        id: String(u._id),
        memberId: u.respondentID || null,
        name: [u.name?.first, u.name?.last ? `${String(u.name.last).slice(0, 1)}.` : ""].filter(Boolean).join(" "),
        email: full ? u.mail || "" : maskEmail(u.mail),
        phone: full ? u.phone || "" : maskPhone(u.phone),
        category: u.category,
        segment: memberType(u),
        status: statusOf(u),
        country: a0.country || null,
        birthYear: birthYear(u.dob),
        gender: GENDERS.includes(u.gender) ? u.gender : null,
        age: ageYears(u.dob),
        qualityScore: u.qualityScore ?? 100,
        emailVerified: u.isVerified?.email || "unverified",
        phoneVerified: u.isVerified?.phone || "unverified",
        registrationStatus: u.registrationStatus || "active",
        signedUpAt: u.createdAt,
        lastActivityAt: u.lastActivityAt || null,
        device: deviceView(u),
        profileCheckedAt: u.profileCheckedAt || null,
        archivedAt: u.archivedAt || null,
        ...(statusOf(u) === "deleted" ? { deletedAt: u.deletedAt || null, restoreUntil: u.deletedAt ? new Date(new Date(u.deletedAt).getTime() + RESTORE_DAYS * DAY) : null, statusReason: u.statusReason || null } : {}),
        marketingOptIn: Marketing.view(u),
    };
}

/** Members table columns MADP can sort by, and the stored field each one sorts on. Nothing else is accepted. */
export const SORTS = {
    name: "name.first",
    memberId: "respondentID",
    email: "mail",
    phone: "phone",
    segment: "category",
    country: "address.0.country",
    born: "dob",
    gender: "gender",
    quality: "qualityScore",
    status: "memberStatus",
    marketing: "marketingOptIn.granted",
    signedUp: "createdAt",
    lastActivity: "lastActivityAt",
    device: "device.kind",
    os: "device.os",
};

// Text columns sort case-insensitively ("anna" next to "Anna").
const TEXT_SORTS = new Set(["name", "memberId", "email", "segment", "country", "status", "gender"]);

// Question keys MADP may ask answers for in the list ("type" columns: B2B designation, HCP specialty, ...). At most 8.
const MAX_TYPE_QUESTIONS = 8;
const typeKeys = (v) => [...new Set(String(v || "").split(",").map((s) => s.trim().toLowerCase()).filter((s) => /^[\w.:-]{1,80}$/.test(s)))].slice(0, MAX_TYPE_QUESTIONS);

/** For each member on the page: the option labels they chose for each asked question ({ [question]: [label, ...] }). */
async function typeAnswers(origin, users, keys) {
    if (!keys.length || !users.length) return new Map();
    const ids = users.map((u) => String(u._id));
    const [answers, options] = await Promise.all([
        Answers.find({ origin, user: { $in: ids }, question: { $in: keys }, isDeleted: { $ne: true } }).select("+answer user question").lean(),
        Option.find({ origin, question: { $in: keys }, isDeleted: { $ne: true } }).select("question value label").lean(),
    ]);
    const label = new Map(options.map((o) => [`${o.question}\u0000${o.value}`, o.label || o.value]));
    const out = new Map();
    for (const a of answers) {
        const vals = (Array.isArray(a.answer) ? a.answer : [a.answer]).filter((x) => x != null && String(x).trim() !== "");
        if (!vals.length) continue;
        const m = out.get(a.user) || {};
        m[a.question] = vals.map((v) => label.get(`${a.question}\u0000${v}`) ?? String(v)).slice(0, 10);
        out.set(a.user, m);
    }
    return out;
}

/** Search (spec: email, phone, member ID, name, country, segment, status, sign-up date, quality, activity). */
export async function search(origin, q = {}) {
    const f = { origin, isDeleted: { $ne: true } };
    const term = String(q.q || "").trim().slice(0, 100);
    if (term) {
        if (isId(term)) f._id = oid(term);
        else if (term.includes("@")) f.mail = term.toLowerCase();
        else if (/^\+?\d[\d\s-]{5,}$/.test(term)) f.phone = { $regex: `${escape(term.replace(/[\s-]/g, "").replace(/^\+/, ""))}$` };
        else {
            const r = { $regex: `^${escape(term)}`, $options: "i" };
            f.$or = [{ respondentID: term }, { "name.first": r }, { "name.last": r }];
        }
    }
    if (q.category) f.category = String(q.category);
    if (q.segment === "teen") f.category = { $regex: "minor" };
    // Admins without teen.read (checked in MADP) never get teen rows, and teens don't count in their totals.
    if (q.noTeens) f.$and = [...(f.$and || []), { category: { $not: /minor/ } }];
    // marketing e-mail consent: granted, withdrawn, or never asked (unset counts as no)
    if (q.marketing === "granted") f["marketingOptIn.granted"] = true;
    else if (q.marketing === "withdrawn") f["marketingOptIn.granted"] = false;
    else if (q.marketing === "unset") f["marketingOptIn.granted"] = { $exists: false };
    // Deleted members are hidden unless asked for (the Archive page in MADP lists them with status=deleted).
    if (q.status) f.memberStatus = q.status === "active" ? { $in: [null, "active"] } : String(q.status);
    else f.memberStatus = { $ne: "deleted" };
    if (q.country) f["address.0.country"] = String(q.country).toLowerCase();
    if (q.from || q.to) f.createdAt = { ...(q.from ? { $gte: new Date(q.from) } : {}), ...(q.to ? { $lte: new Date(q.to) } : {}) };
    if (q.qualityMin != null || q.qualityMax != null)
        f.qualityScore = { ...(q.qualityMin != null ? { $gte: Number(q.qualityMin) } : {}), ...(q.qualityMax != null ? { $lte: Number(q.qualityMax) } : {}) };
    if (q.inactiveSince) f.$and = [...(f.$and || []), { $or: [{ lastActivityAt: null }, { lastActivityAt: { $lt: new Date(q.inactiveSince) } }] }];
    if (q.dueBefore) f.$and = [...(f.$and || []), { $or: [{ profileCheckedAt: null, createdAt: { $lt: new Date(q.dueBefore) } }, { profileCheckedAt: { $lt: new Date(q.dueBefore) } }] }];
    if (GENDERS.includes(q.gender)) f.gender = q.gender;
    deviceFilter(q, f);
    // Age column: whole years today, as a date of birth range.
    const years = (v) => (/^\d{1,3}$/.test(String(v ?? "")) ? Number(v) : null);
    const ageMin = years(q.ageMin), ageMax = years(q.ageMax);
    if (ageMin != null || ageMax != null) {
        const now = new Date();
        const back = (n) => new Date(Date.UTC(now.getUTCFullYear() - n, now.getUTCMonth(), now.getUTCDate()));
        f.$and = [...(f.$and || []), { dob: { ...(ageMin != null ? { $lte: back(ageMin) } : {}), ...(ageMax != null ? { $gt: back(ageMax + 1) } : {}) } }];
    }
    // Born column: birth year range, on the stored date of birth (UTC year boundaries).
    const yr = (v) => (/^\d{4}$/.test(String(v ?? "")) ? Number(v) : null);
    const bornFrom = yr(q.bornFrom), bornTo = yr(q.bornTo);
    if (bornFrom != null || bornTo != null)
        f.dob = { ...(bornFrom != null ? { $gte: new Date(Date.UTC(bornFrom, 0, 1)) } : {}), ...(bornTo != null ? { $lt: new Date(Date.UTC(bornTo + 1, 0, 1)) } : {}) };
    const page = Math.max(1, Math.min(10000, Number(q.page) || 1));
    const by = Object.hasOwn(SORTS, q.sort) ? q.sort : null;
    const dir = q.dir === "asc" ? 1 : -1;
    const order = by ? { [SORTS[by]]: dir, _id: dir } : { createdAt: -1, _id: -1 };
    const [items, total] = await Promise.all([
        (TEXT_SORTS.has(by) ? User.find(f).collation({ locale: "en", strength: 2 }) : User.find(f)).sort(order).skip((page - 1) * PAGE_SIZE).limit(PAGE_SIZE).lean(),
        User.countDocuments(f),
    ]);
    // `sort` tells MADP the whole list is sorted, so it doesn't sort only the page on screen.
    const keys = typeKeys(q.typeQuestions);
    const types = await typeAnswers(origin, items, keys);
    const full = q.full === "1" || q.full === 1 || q.full === true;
    const rows = items.map((u) => (keys.length ? { ...row(u, full), types: types.get(String(u._id)) || {} } : row(u, full)));
    return { items: rows, total, page, pageSize: PAGE_SIZE, sort: by ? { by, dir: dir === 1 ? "asc" : "desc" } : null };
}

async function load(origin, id) {
    if (!isId(id)) throw new AdminError("not_found", "Member not found", 404);
    const u = await User.findOne({ _id: oid(id), origin, isDeleted: { $ne: true } }).lean();
    if (!u) throw new AdminError("not_found", "Member not found", 404);
    return u;
}

/** Member page, overview tab plus the counts for the other tabs. Points come from the ledger. */
export async function detail(origin, id, { full } = {}) {
    const u = await load(origin, id);
    const user = { _id: u._id, category: u.category };
    const [list, surveys, answers, redemptions, tickets, teen, segmentChanges] = await Promise.all([
        ledgerEntries(user, origin).catch(() => []),
        Response.aggregate([{ $match: { user: u._id, origin, isDeleted: { $ne: true } } }, { $group: { _id: "$status", n: { $sum: 1 } } }]),
        Answers.countDocuments({ user: u._id, origin, isDeleted: { $ne: true } }),
        Redemption.countDocuments({ user: u._id, origin }),
        u.mail ? SupportTicket.countDocuments({ origin, "issueRaisedBy.email": u.mail, isDeleted: { $ne: true } }) : 0,
        memberType(u) === "teen" ? TeenRegistration.findOne({ origin, user: u._id }).select("status reference createdAt updatedAt").lean() : null,
        SegmentChange.find({ origin, user: u._id }).sort({ createdAt: -1 }).limit(20).lean(),
    ]);
    const a0 = u.address?.[0] || {};
    return {
        ...row(u, full === "1" || full === true),
        fullName: [u.name?.first, u.name?.middle, u.name?.last].filter(Boolean).join(" "),
        gender: u.gender,
        timezone: u.timezone,
        city: a0.city || null,
        state: a0.state || null,
        statusReason: u.statusReason || null,
        statusChangedAt: u.statusChangedAt || null,
        terms: u.terms || [],
        consent: u.consent || {},
        guardian: u.parent?.email ? { email: maskEmail(u.parent.email), relation: u.parent.relation || null, consent: u.parent.consent ?? null, consentVersion: u.parent.consentVersion || null, consentAt: u.parent.consentAt || null } : null,
        teen: teen ? { status: teen.status, reference: teen.reference, since: teen.updatedAt } : null,
        points: balances(list),
        counts: {
            surveys: Object.fromEntries(surveys.map((s) => [s._id || "unknown", s.n])),
            answers,
            redemptions,
            tickets,
            ledgerEntries: list.length,
        },
        marketingOptInHistory: (u.marketingOptInHistory || []).slice(-20).reverse(),
        segmentChanges: segmentChanges.map((c) => ({ from: c.from, to: c.to, reason: c.reason, actor: c.actor, at: c.createdAt })),
    };
}

/** Ledger tab: every point movement, newest first. */
export async function ledger(origin, id) {
    const u = await load(origin, id);
    const list = await ledgerEntries({ _id: u._id, category: u.category }, origin);
    return { entries: list.slice(0, 500), balances: balances(list) };
}

const EDITABLE = {
    "name.first": (v) => typeof v === "string" && v.trim().length >= 1 && v.length <= 80,
    "name.middle": (v) => typeof v === "string" && v.length <= 80,
    "name.last": (v) => typeof v === "string" && v.length <= 80,
    gender: (v) => ["Male", "Female", "Other"].includes(v),
    timezone: (v) => typeof v === "string" && /^[A-Za-z_]+(\/[A-Za-z0-9_+-]+)*$/.test(v),
    "isVerified.email": (v) => ["unverified", "verified", "rejected"].includes(v),
    "isVerified.phone": (v) => ["unverified", "verified", "rejected"].includes(v),
    "isVerified.video": (v) => ["unverified", "verified", "rejected"].includes(v),
    "isVerified.inPersonVisit": (v) => ["unverified", "verified", "rejected"].includes(v),
};

/** Edit allowed fields only; returns old and new values for MADP's audit entry. */
export async function update(origin, id, patch = {}) {
    const u = await load(origin, id);
    const set = {};
    const before = {};
    for (const [k, v] of Object.entries(patch)) {
        if (!EDITABLE[k]) throw new AdminError("field_not_editable", `${k} cannot be edited here`);
        if (!EDITABLE[k](v)) throw new AdminError("invalid_value", `Invalid value for ${k}`);
        const old = k.split(".").reduce((o, p) => (o == null ? o : o[p]), u);
        if (old !== v) {
            set[k] = typeof v === "string" ? v.trim() : v;
            before[k] = old ?? null;
        }
    }
    if (Object.keys(set).length) await User.updateOne({ _id: u._id, origin }, { $set: set });
    return { before, after: set };
}

/**
 * Soft delete (contract 1.3.0): the member is hidden from search, duplicate checks, mailings and audiences, and cannot
 * sign in. Nothing is erased or moved: points, answers and history stay, and undelete puts back the old status.
 */
export async function remove(origin, id, reason, actor = null) {
    if (!reason || String(reason).trim().length < 5) throw new AdminError("reason_required", "A reason is required");
    const u = await load(origin, id);
    const from = statusOf(u);
    if (from === "deleted") throw new AdminError("already_deleted", "This member is already deleted", 409);
    const now = new Date();
    const r = await User.updateOne(
        { _id: u._id, origin, memberStatus: u.memberStatus ?? null },
        { $set: { memberStatus: "deleted", deletedFrom: from, deletedAt: now, deletedBy: actor ? String(actor).slice(0, 80) : null, statusReason: String(reason).trim().slice(0, 500), statusChangedAt: now } },
    );
    if (!r.matchedCount) throw new AdminError("conflict", "The member changed just now. Reload and try again.", 409);
    await mongoose.connection.db.collection("OTP").deleteMany({ origin, user: u._id }); // no sign-in codes left
    const restoreUntil = new Date(now.getTime() + RESTORE_DAYS * DAY);
    return { before: { status: from }, after: { status: "deleted", restoreUntil } };
}

/** Undo a delete within RESTORE_DAYS: the member gets back the status they had before. */
export async function undelete(origin, id, reason) {
    if (!reason || String(reason).trim().length < 5) throw new AdminError("reason_required", "A reason is required");
    const u = await load(origin, id);
    if (statusOf(u) !== "deleted") throw new AdminError("not_deleted", "This member is not deleted", 409);
    const at = u.deletedAt ? new Date(u.deletedAt).getTime() : 0;
    if (!at || Date.now() - at > RESTORE_DAYS * DAY) throw new AdminError("restore_window_over", `A delete can only be undone within ${RESTORE_DAYS} days`, 409);
    const to = STATUSES.includes(u.deletedFrom) && u.deletedFrom !== "deleted" ? u.deletedFrom : "active";
    const r = await User.updateOne(
        { _id: u._id, origin, memberStatus: "deleted" },
        { $set: { memberStatus: to, statusReason: `Restored: ${String(reason).trim()}`.slice(0, 500), statusChangedAt: new Date() }, $unset: { deletedAt: "", deletedFrom: "", deletedBy: "" } },
    );
    if (!r.matchedCount) throw new AdminError("conflict", "The member changed just now. Reload and try again.", 409);
    return { before: { status: "deleted" }, after: { status: to } };
}

/**
 * Permanent delete from the Archive: only a member who is already deleted, and only by another admin than the one who
 * deleted them (four eyes). The member record, profile answers, sign-in codes and teen registration are removed for
 * good; the ledger, survey responses and payouts keep only the member id, for accounting. Support tickets lose the
 * name and e-mail. Tombstones tell MADP's changes feed to drop its copy. This cannot be undone.
 */
export async function purge(origin, id, reason, actor = null) {
    if (!reason || String(reason).trim().length < 5) throw new AdminError("reason_required", "A reason is required");
    const u = await load(origin, id);
    if (statusOf(u) !== "deleted") throw new AdminError("not_deleted", "Delete the member first; only deleted members can be removed for good", 409);
    if (actor && u.deletedBy && String(actor) === String(u.deletedBy))
        throw new AdminError("four_eyes", "A second admin must confirm a permanent delete", 409);
    const db = mongoose.connection.db;
    const r = await User.deleteOne({ _id: u._id, origin, memberStatus: "deleted" });
    if (!r.deletedCount) throw new AdminError("conflict", "The member changed just now. Reload and try again.", 409);
    const [answers] = await Promise.all([
        Answers.deleteMany({ origin, user: String(u._id) }),
        db.collection("OTP").deleteMany({ origin, user: u._id }),
        TeenRegistration.deleteMany({ origin, user: u._id }),
        PartnerSurvey.deleteMany({ origin, user: u._id }), // the member's personal survey links
        ProfilePrompt.deleteMany({ origin, user: String(u._id) }), // what they did with the profile pop-up
        forgetSocialRewards(origin, u._id), // posts and screenshots sent for Social Media Rewards
        EventThemePref.deleteMany({ origin, user: String(u._id) }), // which special-day themes they wanted
        forgetConnect(origin, u._id), // answers about Connect
        forgetMails(origin, u.mail), // what the e-mails to them looked like
        SupportTicket.updateMany({ origin, "issueRaisedBy.user": u._id }, { $set: { "issueRaisedBy.name": "Deleted member", "issueRaisedBy.email": null } }),
    ]);
    await Tombstone.create([{ kind: "member", user: String(u._id), origin }, { kind: "answers", user: String(u._id), origin }]);
    return { before: { status: "deleted" }, after: { status: "purged" }, removed: { answers: answers.deletedCount } };
}

const MOVES = {
    suspend: { from: ["active"], to: "suspended" },
    ban: { from: ["active", "suspended", "archived"], to: "banned" },
    reactivate: { from: ["suspended", "banned"], to: "active" },
    archive: { from: ["active"], to: "archived" },
    restore: { from: ["archived"], to: "active" },
};
export const ACTIONS = Object.keys(MOVES);

/** Suspend, ban, reactivate, archive or restore. Suspended and banned members cannot sign in or use the member API. */
export async function setStatus(origin, id, action, reason) {
    const move = MOVES[action];
    if (!move) throw new AdminError("bad_action", "Unknown action");
    if (!reason || String(reason).trim().length < 5) throw new AdminError("reason_required", "A reason is required");
    const u = await load(origin, id);
    const from = statusOf(u);
    if (!move.from.includes(from)) throw new AdminError("bad_transition", `Cannot ${action} a member who is ${from}`, 409);
    const now = new Date();
    await User.updateOne(
        { _id: u._id, origin },
        { $set: { memberStatus: move.to, statusReason: String(reason).trim().slice(0, 500), statusChangedAt: now, ...(move.to === "archived" ? { archivedAt: now } : {}), ...(from === "archived" ? { archivedAt: null } : {}) } },
    );
    return { before: { status: from }, after: { status: move.to } };
}

/**
 * Segment change between adult segments (Consumer and Business Professional, or MHO's adult segments). Answers are
 * kept. A teen's move to an adult account follows the teen module, never this route.
 */
export async function changeSegment(origin, id, category, reason, actor) {
    if (!reason || String(reason).trim().length < 5) throw new AdminError("reason_required", "A reason is required");
    const to = String(category || "").trim().toLowerCase();
    if (!to || to.includes("minor")) throw new AdminError("bad_segment", "Teen accounts are managed in the Teen module");
    const u = await load(origin, id);
    if (String(u.category).includes("minor")) throw new AdminError("teen_member", "A teen's move to an adult account follows the turning-18 path", 409);
    const known = await Category.countDocuments({ origin, name: to, isDeleted: { $ne: true } });
    if (!known) throw new AdminError("unknown_segment", `No category ${to} on this brand`);
    if (u.category === to) return { before: { category: to }, after: { category: to } };
    await User.updateOne({ _id: u._id, origin }, { $set: { category: to } });
    await SegmentChange.create({ origin, user: u._id, from: u.category, to, reason: String(reason).trim().slice(0, 500), actor });
    return { before: { category: u.category }, after: { category: to } };
}

const UNMASKABLE = ["email", "phone", "dob", "address", "payment", "guardianEmail"];
/** Full values of the fields asked for. MADP checks pii.view, asks for a reason and writes the audit entry. */
export async function unmask(origin, id, fields = []) {
    const want = [...new Set(fields)].filter((f) => UNMASKABLE.includes(f));
    if (!want.length) throw new AdminError("no_fields", `Ask for one of: ${UNMASKABLE.join(", ")}`);
    const u = await load(origin, id);
    const out = {};
    if (want.includes("email")) out.email = u.mail || null;
    if (want.includes("phone")) out.phone = u.phone || null;
    if (want.includes("dob")) out.dob = u.dob || null;
    if (want.includes("address")) out.address = u.address || [];
    if (want.includes("payment")) out.payment = u.paymentMethod || null;
    if (want.includes("guardianEmail")) out.guardianEmail = u.parent?.email || null;
    return { fields: want, values: out };
}

/**
 * Six-month activity check (decided by Kunal, 24 Nov 2026). Works out each member's last activity (sign-up, survey,
 * profile answer, redemption), stores it, and archives active members with none in `months`. Dry run by default.
 * Archived members keep points and answers; they get no invitations and do not count in panel size.
 */
export async function archiveRun(origin, { months = 6, dryRun = true, now = new Date() } = {}) {
    const m = Math.max(1, Math.min(60, Number(months) || 6));
    const cutoff = new Date(now);
    cutoff.setUTCMonth(cutoff.getUTCMonth() - m);
    const last = new Map();
    const bump = (rows) => {
        for (const r of rows) {
            const k = String(r._id);
            if (r.at && (!last.has(k) || last.get(k) < r.at)) last.set(k, r.at);
        }
    };
    const group = (Model, extra = {}) =>
        Model.aggregate([{ $match: { origin, ...extra } }, { $group: { _id: "$user", at: { $max: "$updatedAt" } } }]);
    bump(await group(Response, { status: { $nin: ["invited", ""] } }));
    bump(await group(Answers));
    bump(await group(Redemption));
    const members = await User.find({ origin, isDeleted: { $ne: true } }).select("createdAt lastActivityAt memberStatus").lean();
    const toArchive = [];
    const ops = [];
    for (const u of members) {
        const at = [u.createdAt, u.lastActivityAt, last.get(String(u._id))].filter(Boolean).map((d) => new Date(d)).sort((a, b) => b - a)[0] || null;
        if (at && (!u.lastActivityAt || new Date(u.lastActivityAt) < at)) ops.push({ updateOne: { filter: { _id: u._id, origin }, update: { $set: { lastActivityAt: at } } } });
        if (statusOf(u) === "active" && at && at < cutoff) toArchive.push(String(u._id));
    }
    if (!dryRun) {
        if (ops.length) await User.bulkWrite(ops, { ordered: false });
        if (toArchive.length)
            await User.updateMany(
                { _id: { $in: toArchive.map(oid) }, origin, memberStatus: { $in: [null, "active"] } },
                { $set: { memberStatus: "archived", archivedAt: now, statusChangedAt: now, statusReason: `No activity in ${m} months` } },
            );
    }
    return { dryRun: Boolean(dryRun), months: m, cutoff, checked: members.length, activityUpdated: ops.length, archived: toArchive.length, sample: toArchive.slice(0, 20) };
}

/** Bulk restore of archived members (spec: Members module bulk restore). */
export async function bulkRestore(origin, ids = [], reason) {
    if (!reason || String(reason).trim().length < 5) throw new AdminError("reason_required", "A reason is required");
    const valid = [...new Set(ids)].filter(isId).slice(0, 1000);
    const r = await User.updateMany(
        { _id: { $in: valid.map(oid) }, origin, memberStatus: "archived" },
        { $set: { memberStatus: "active", archivedAt: null, statusChangedAt: new Date(), statusReason: String(reason).trim().slice(0, 500), lastActivityAt: new Date() } },
    );
    return { asked: valid.length, restored: r.modifiedCount };
}

/**
 * Record a member's marketing opt-out on their behalf (for example, they asked by e-mail or phone). An admin can only
 * withdraw consent: opting someone in has to come from the member's own tick.
 */
export async function marketingOptOut(origin, id, reason, actor) {
    const u = await load(origin, id);
    if (!String(reason || "").trim()) throw new AdminError("reason_required", "Give a reason");
    return Marketing.setOptIn(u._id, origin, false, "admin", `madp:${actor || "admin"}`)
        .catch((e) => { throw new AdminError(e.code || "conflict", e.message, e.status || 409); });
}

// ---- contact details on the member's request (MADP Panel API Contract 1.9.0, admin.members.contact) ----------------
// MADP checks the admin's permissions (members.edit and pii.view), the reason and writes the audit entry; this panel
// checks the values again. A changed e-mail or phone is set to "unverified", so the member confirms it again; they still
// sign in with the new e-mail and their password. The answer carries masked values only.
export const CONTACT_FIELDS = ["email", "phone", "dob", "address"];
const ADDRESS_PARTS = ["house", "street", "city", "state", "country", "zipcode"];
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const sameDay = (a, b) => a && b && new Date(a).toISOString().slice(0, 10) === new Date(b).toISOString().slice(0, 10);
const maskAddress = (a) => (a ? { city: a.city || null, country: a.country || null } : null);

/** E.164 (+919876543210) from what the admin typed (+91 98765 43210, 919876543210...), or null when not a valid number. */
export function normalPhone(v) {
    const digits = String(v || "").replace(/[\s().-]/g, "");
    if (!/^\+?\d{6,15}$/.test(digits)) return null;
    const p = parsePhoneNumberFromString(digits.startsWith("+") ? digits : `+${digits}`);
    return p && p.isValid() ? p.format("E.164") : null;
}

/**
 * How the panel keeps a phone: country code and number as digits, without "+" (919876543210), as sign-up and the
 * member's own edit save it. The User model's validator and the panel screens put the "+" in front themselves, so a
 * stored "+" showed as "++91..." and failed "is not a valid phone number" on the member's next save.
 */
export const storedPhone = (e164) => String(e164 || "").replace(/^\+/, "");

export async function updateContact(origin, id, body = {}) {
    if (String(body.reason ?? "").trim().length < 5) throw new AdminError("reason_required", "A reason is required");
    const unknown = Object.keys(body).filter((k) => !["reason", "ticket_no", ...CONTACT_FIELDS].includes(k));
    if (unknown.length) throw new AdminError("field_not_editable", `${unknown.join(", ")} cannot be edited here`);
    if (!CONTACT_FIELDS.some((k) => body[k] !== undefined)) throw new AdminError("no_fields", `Send one of: ${CONTACT_FIELDS.join(", ")}`);
    const u = await load(origin, id);
    const set = {};
    const before = {};
    const after = {};

    if (body.email !== undefined) {
        const mail = String(body.email ?? "").trim().toLowerCase();
        if (!EMAIL_RE.test(mail) || mail.length > 254) throw new AdminError("invalid_value", "Invalid value for email");
        if (mail !== u.mail) {
            // taken in any brand, however typed (+tags, Gmail dots): utils/signupGuard.js
            if ((await takenBy(User.collection, { mail, exceptId: u._id })).mail)
                throw new AdminError("email_in_use", "Another member already uses this e-mail (in this or another panel)", 409);
            set.mail = mail;
            set.mailKey = mailKey(mail);
            set["isVerified.email"] = "unverified";
            before.email = maskEmail(u.mail);
            after.email = maskEmail(mail);
            after["isVerified.email"] = "unverified";
        }
    }
    if (body.phone !== undefined) {
        const raw = String(body.phone ?? "").trim();
        const e164 = raw === "" ? "" : normalPhone(raw);
        if (e164 === null) throw new AdminError("invalid_value", "Invalid value for phone: give the number with its country code");
        const phone = storedPhone(e164);
        const was = String(u.phone || "");
        if (phone && phone !== was && storedPhone(was) === phone) {
            // the same number, saved with a "+" by an earlier build: only the format is put right
            set.phone = phone;
            set.phoneKey = phoneKey(phone);
        } else if (phone !== was) {
            // a Teen's optional phone is often a parent's, so it is not compared (as at sign-up)
            if (phone && !/minor|teen/i.test(String(u.category || "")) && (await takenBy(User.collection, { phone, exceptId: u._id })).phone)
                throw new AdminError("phone_in_use", "Another member already uses this phone number (in this or another panel)", 409);
            set.phone = phone;
            set.phoneKey = phone ? phoneKey(phone) : null;
            set["isVerified.phone"] = "unverified";
            before.phone = maskPhone(was && !was.startsWith("+") ? `+${was}` : was);
            after.phone = maskPhone(e164);
            after["isVerified.phone"] = "unverified";
        }
    }
    if (body.dob !== undefined) {
        const s = String(body.dob ?? "");
        const d = /^\d{4}-\d{2}-\d{2}$/.test(s) ? new Date(`${s}T00:00:00.000Z`) : null;
        const age = d && !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s ? ageYears(d) : null;
        if (age === null || age < 13 || age > 120) throw new AdminError("invalid_value", "Invalid value for dob: a date like 1990-04-21, age 13 to 120");
        if (!sameDay(d, u.dob)) {
            const wasTeen = u.dob ? ageYears(u.dob) < 18 : memberType(u) === "teen";
            if (wasTeen !== age < 18)
                throw new AdminError("dob_changes_age_group", "This date of birth moves the member across 18: use the teen path for that", 409);
            set.dob = d;
            before.birthYear = birthYear(u.dob);
            after.birthYear = birthYear(d);
        }
    }
    if (body.address !== undefined) {
        const a = body.address;
        if (!a || typeof a !== "object" || Array.isArray(a)) throw new AdminError("invalid_value", "Invalid value for address");
        const extra = Object.keys(a).filter((k) => !ADDRESS_PARTS.includes(k));
        if (extra.length) throw new AdminError("invalid_value", `Invalid address part: ${extra.join(", ")}`);
        const a0 = Array.isArray(u.address) && u.address[0] ? u.address[0] : null;
        const next = { ...(a0 || {}), tag: a0?.tag || "home" };
        let changed = false;
        for (const k of ADDRESS_PARTS) {
            if (a[k] === undefined) continue;
            const v = String(a[k] ?? "").trim().toLowerCase();
            if (v.length > (k === "zipcode" ? 20 : 120)) throw new AdminError("invalid_value", `Invalid value for address ${k}`);
            if (v !== String(a0?.[k] ?? "")) {
                next[k] = v;
                changed = true;
            }
        }
        if (changed) {
            if (a0) set["address.0"] = next;
            else set.address = [next];
            before.address = maskAddress(a0);
            after.address = maskAddress(next);
        }
    }
    if (Object.keys(set).length) await User.updateOne({ _id: u._id, origin }, { $set: set });
    return { changed: Object.keys(after).filter((k) => !k.startsWith("isVerified.")).map((k) => (k === "birthYear" ? "dob" : k)), before, after };
}
