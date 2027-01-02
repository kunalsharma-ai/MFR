// Teen Panel and guardians (super admin spec module 13), including the turning-18 path.
//
// Guardian details stay masked; the teen's own record shows a first name and initial, birth year and age only.
// Turning 18: a teen whose 18th birthday has passed moves to the adult Consumer segment ("b2c") on an admin's
// decision with a reason. The move is logged in SegmentChange, the guardian's links stop working, and any reward
// request still waiting for the guardian is cancelled (the points come back). Answers and points are kept. The guardian
// record and consent evidence are kept as they were: deleting them is a data request, not this step.
import mongoose from "mongoose";
import { User, TeenRegistration, TeenGuardian, TeenConsent, GuardianLink, Redemption, SegmentChange } from "../model/index.js";
import { AdminError } from "./http.js";
import * as Teen from "../teen/service.js";
import * as Adult from "../teen/adult.js";
import { maskEmail, birthYear } from "./mask.js";

const oid = (v) => new mongoose.Types.ObjectId(String(v));
const isId = (v) => /^[a-f0-9]{24}$/i.test(String(v || ""));
const TEEN = "b2c-minor";
const ADULT = "b2c";
const DAY = 86400000;

export function ageOn(dob, now = new Date()) {
    const d = new Date(dob);
    if (isNaN(d)) return null;
    let a = now.getUTCFullYear() - d.getUTCFullYear();
    if (now.getUTCMonth() < d.getUTCMonth() || (now.getUTCMonth() === d.getUTCMonth() && now.getUTCDate() < d.getUTCDate())) a -= 1;
    return a;
}
export function eighteenth(dob) {
    const d = new Date(dob);
    if (isNaN(d)) return null;
    const t = new Date(Date.UTC(d.getUTCFullYear() + 18, d.getUTCMonth(), d.getUTCDate()));
    // 29 Feb birthdays turn 18 on 1 Mar in a non-leap year (Date.UTC rolls over by itself)
    return t;
}
const short = (u) => [u?.name?.first, u?.name?.last ? `${String(u.name.last)[0]}.` : ""].filter(Boolean).join(" ");

async function regsFor(origin, ids) {
    const regs = await TeenRegistration.find({ origin, teen: { $in: ids } }).sort({ createdAt: -1 }).lean();
    const latest = new Map();
    for (const r of regs) if (!latest.has(String(r.teen))) latest.set(String(r.teen), r);
    const gs = await TeenGuardian.find({ _id: { $in: [...latest.values()].map((r) => r.guardian) } }).select("relation email name").lean();
    const gById = new Map(gs.map((g) => [String(g._id), g]));
    return { latest, gById };
}

function teenView(u, reg, g, now) {
    const t18 = eighteenth(u.dob);
    return {
        id: String(u._id), name: short(u), birthYear: birthYear(u.dob), age: ageOn(u.dob, now), turns18: t18,
        daysTo18: t18 ? Math.ceil((t18 - now) / DAY) : null, memberStatus: u.memberStatus || null,
        adultMove: u.adultMove?.stage ? { stage: u.adultMove.stage, since: u.adultMove.since || null, deadline: u.adultMove.deadline || null, notifiedAt: u.adultMove.notifiedAt || null } : (u.adultMove?.notifiedAt ? { stage: null, notifiedAt: u.adultMove.notifiedAt } : null),
        registration: reg ? { reference: reg.reference, status: reg.status, activatedAt: reg.activatedAt || null } : null,
        guardian: g ? { relation: g.relation, email: maskEmail(g.email), firstName: g.name?.first || "" } : null,
    };
}

/** Teens of the brand. `turning18=<days>` keeps those whose 18th birthday is within that many days (or already past). */
export async function list(origin, q = {}) {
    const now = new Date();
    const f = { origin, category: TEEN, isDeleted: { $ne: true } };
    // "Waiting to accept adult terms": turned 18, the move has started, not yet accepted
    if (q.stage === "turning_adult") f["adultMove.stage"] = "turning_adult";
    else if (q.turning18 !== undefined) {
        const days = Math.min(365, Math.max(0, Number(q.turning18) || 30));
        // 18th birthday <= now + days  <=>  dob <= (now + days) - 18 years
        const limit = new Date(now.getTime() + days * DAY);
        limit.setUTCFullYear(limit.getUTCFullYear() - 18);
        f.dob = { $lte: limit };
    }
    const users = await User.find(f).select("name dob memberStatus adultMove").sort({ dob: 1 }).limit(500).lean();
    const { latest, gById } = await regsFor(origin, users.map((u) => u._id));
    const items = users.map((u) => { const r = latest.get(String(u._id)); return teenView(u, r, r && gById.get(String(r.guardian)), now); });
    return { total: items.length, due: items.filter((x) => x.age !== null && x.age >= 18).length, items };
}

/** One teen: registration history, consent records (versions and dates, never the IP), guardian links. */
export async function get(origin, id) {
    if (!isId(id)) throw new AdminError("not_found", "Not found", 404);
    const u = await User.findOne({ _id: oid(id), origin, category: TEEN }).select("name dob memberStatus createdAt adultMove").lean();
    if (!u) throw new AdminError("not_found", "Not found", 404);
    const { latest, gById } = await regsFor(origin, [u._id]);
    const reg = latest.get(String(u._id));
    const [consents, links, waiting] = await Promise.all([
        reg ? TeenConsent.find({ registration: reg._id, origin }).select("party version acceptedAt statements").lean() : [],
        GuardianLink.find({ teen: u._id, origin }).select("purpose expiresAt usedAt revokedAt createdAt").sort({ createdAt: -1 }).limit(20).lean(),
        Redemption.countDocuments({ user: u._id, origin, status: "guardian_pending" }),
    ]);
    return {
        ...teenView(u, reg, reg && gById.get(String(reg.guardian)), new Date()),
        history: reg?.history || [],
        consents: consents.map((c) => ({ party: c.party, version: c.version, acceptedAt: c.acceptedAt, accepted: (c.statements || []).filter((s) => s.accepted).map((s) => s.id) })),
        links: links.map((l) => ({ purpose: l.purpose, createdAt: l.createdAt, expiresAt: l.expiresAt, used: Boolean(l.usedAt), revoked: Boolean(l.revokedAt) })),
        rewardsWaitingForGuardian: waiting,
    };
}

/** Stop every guardian link of a teen (e.g. the guardian asks, or a link went to the wrong inbox). */
export async function revokeLinks(origin, id, reason) {
    if (!isId(id)) throw new AdminError("not_found", "Not found", 404);
    if (!reason || String(reason).trim().length < 5) throw new AdminError("reason_required", "A reason is required");
    const u = await User.exists({ _id: oid(id), origin, category: TEEN });
    if (!u) throw new AdminError("not_found", "Not found", 404);
    const r = await GuardianLink.updateMany({ teen: oid(id), origin, revokedAt: null }, { $set: { revokedAt: new Date() } });
    return { revoked: r.modifiedCount };
}

/**
 * "Move now": support moves a teen who has turned 18 to an adult segment (b2c or b2b), for example when the member
 * accepted the adult terms by phone. dryRun (the default) says what would happen. The real move is the same one the
 * member's own acceptance runs (teen/adult.js): answers and points kept, parent-answered data and guardian details
 * deleted, guardian links stopped, rewards waiting for the guardian cancelled.
 */
export async function graduate(origin, id, { reason, dryRun = true, segment = ADULT } = {}, actor) {
    if (!isId(id)) throw new AdminError("not_found", "Not found", 404);
    const u = await User.findOne({ _id: oid(id), origin, isDeleted: { $ne: true } }).select("category dob").lean();
    if (!u) throw new AdminError("not_found", "Not found", 404);
    if (u.category !== TEEN) throw new AdminError("not_teen", "This member is not on the Teen Panel", 409);
    if (!Adult.ADULT_SEGMENTS.includes(segment)) throw new AdminError("invalid_value", "segment is b2c or b2b");
    const age = ageOn(u.dob);
    if (age === null || age < 18) throw new AdminError("not_18", `The member is ${age ?? "of unknown age"}; the move happens once they turn 18`, 409);
    const [links, waiting] = await Promise.all([
        GuardianLink.countDocuments({ teen: u._id, origin, revokedAt: null, expiresAt: { $gt: new Date() } }),
        Redemption.countDocuments({ user: u._id, origin, status: "guardian_pending" }),
    ]);
    const plan = { from: TEEN, to: segment, age, guardianLinksToStop: links, rewardRequestsToCancel: waiting, answersKept: true, pointsKept: true, parentAnswersDeleted: true, guardianDetailsDeleted: true };
    if (dryRun) return { dryRun: true, ...plan };
    if (!reason || String(reason).trim().length < 5) throw new AdminError("reason_required", "A reason is required");
    try {
        const done = await Adult.completeMove(u._id, origin, { segment, by: `madp:${actor}`, reason: String(reason).trim() });
        return { dryRun: false, ...plan, ...done };
    } catch (e) {
        if (e instanceof Adult.AdultError) throw new AdminError(e.code, e.message, e.status);
        throw e;
    }
}

/** "Close": a teen who turned 18 and is waiting to accept adult terms. Points lapse and a delete request opens. */
export async function closeAdult(origin, id, reason, actor) {
    if (!isId(id)) throw new AdminError("not_found", "Not found", 404);
    if (!reason || String(reason).trim().length < 5) throw new AdminError("reason_required", "A reason is required");
    try {
        return await Adult.closeAccount(oid(id), origin, { by: `madp:${actor}`, reason: String(reason).trim() });
    } catch (e) {
        if (e instanceof Adult.AdultError) throw new AdminError(e.code, e.message, e.status);
        throw e;
    }
}

/** Registration pipeline: counts for all eleven statuses and the open registrations (or one status). */
export const pipeline = (origin, q) => Teen.adminPipeline(origin, q);
/** approve (manual review), cancel, renew (expired invitation) or remind (fresh guardian link by e-mail), each with a reason. */
export async function decideRegistration(origin, id, action, reason, actor) {
    try {
        return await Teen.adminDecide(origin, id, action, reason, actor);
    } catch (e) {
        if (e instanceof Teen.TeenError) throw new AdminError(e.code, e.code === "bad_state" ? `Not possible from ${e.extra?.status || "this status"}` : e.code === "reason_required" ? "Give a reason" : e.code === "email_off" ? "E-mails from the console are off for this brand (Switches: Console e-mails to one member). Nothing was sent." : e.code, e.status);
        throw e;
    }
}

/** The guardian's e-mail on a registration waiting for them (contract 1.14.0, admin.teens.guardian_address). */
const GUARDIAN_EMAIL_ERRORS = {
    bad_state: (e) => `Only a registration still waiting for the guardian's first answer can get a new guardian e-mail (now ${e.extra?.status || "another status"}). Cancel it instead.`,
    reason_required: () => "Give a reason of at least 5 characters",
    invalid_email: () => "Enter a valid e-mail address",
    unchanged: () => "That is already the guardian's e-mail. Use Remind to send the link again.",
    guardian_own_email: () => "The guardian needs their own e-mail address, not the teen's",
    guardian_is_teen: () => "That e-mail belongs to a teen account of this panel",
    not_found: () => "Registration not found",
};
export async function changeGuardianEmail(origin, id, body, actor) {
    try {
        return await Teen.adminChangeGuardianEmail(origin, id, body, actor);
    } catch (e) {
        if (e instanceof Teen.TeenError) throw new AdminError(e.code, (GUARDIAN_EMAIL_ERRORS[e.code] || (() => e.code))(e), e.status);
        throw e;
    }
}

/* ------------------------------------------------------------------------------ parents and teen surveys (1.24.0) */
// Teens who may take a survey today, and the parent who gave the permission (Kunal, 2 Jan 2027). A parent is listed only
// while the permission is active and the teen is 13 to 17; one who said no, withdrew or never answered is never handed
// out. Being listed here is not a yes to surveys of their own: `surveys` is the parent's own answer to that separate,
// optional question on the consent page (since 1.25.0), null when they left it open.
const PARENTS_PAGE = 500;
const teenBorn = (now) => {
    const back = (years) => new Date(Date.UTC(now.getUTCFullYear() - years, now.getUTCMonth(), now.getUTCDate()));
    return { $gt: back(18), $lte: back(13) };
};
const whole = (v, d, max) => { const n = Number.parseInt(v, 10); return Number.isFinite(n) && n >= 1 ? Math.min(n, max) : d; };

/** The parent's own answer about surveys for themselves, as MADP gets it: {answer: yes|no, at} or null. */
const surveysView = (s) => (["yes", "no"].includes(s?.answer) && s.at ? { answer: s.answer, at: s.at } : null);

async function permitted(origin, only = null, now = new Date()) {
    const users = await User.find({
        origin, category: TEEN, dob: teenBorn(now), isDeleted: { $ne: true }, isActive: { $ne: false }, memberStatus: { $in: [null, "active"] },
        "adultMove.stage": { $ne: "turning_adult" }, ...(only ? { _id: { $in: only.filter(isId).map(oid) } } : {}),
    }).select("address timezone").sort({ _id: 1 }).lean();
    const regs = await TeenRegistration.find({ origin, teen: { $in: users.map((u) => u._id) } }).sort({ createdAt: -1 }).select("teen guardian status activatedAt").lean();
    const latest = new Map();
    for (const r of regs) if (!latest.has(String(r.teen))) latest.set(String(r.teen), r);
    const guardians = new Map((await TeenGuardian.find({ origin, _id: { $in: [...latest.values()].map((r) => r.guardian) } }).select("relation name email surveys").lean()).map((g) => [String(g._id), g]));
    return users.flatMap((u) => {
        const reg = latest.get(String(u._id));
        const g = reg?.status === "active" ? guardians.get(String(reg.guardian)) : null;
        if (!g?.email) return [];
        return [{
            teenId: String(u._id), relation: g.relation === "legal_guardian" ? "guardian" : g.relation || null,
            firstName: g.name?.first || "", lastName: g.name?.last || "", email: g.email, memberId: null,
            country: u.address?.[0]?.country || null, timezone: u.timezone || null, permissionAt: reg.activatedAt || null, surveys: surveysView(g.surveys),
        }];
    });
}

/** GET /teens/parents: one row per teen. */
export async function parents(origin, q = {}) {
    const page = whole(q.page, 1, 100000), pageSize = whole(q.limit, 200, PARENTS_PAGE);
    const rows = await permitted(origin);
    return { total: rows.length, page, pageSize, items: rows.slice((page - 1) * pageSize, page * pageSize) };
}

/** Which of these members are teens with an active permission (partnerSurveys.js gives nobody else under 18 a survey). */
export async function teensAllowed(origin, ids) {
    return new Set((await permitted(origin, ids)).map((r) => r.teenId));
}
