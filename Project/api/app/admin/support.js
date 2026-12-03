// Automated support tickets (MADP Panel API Contract 1.6.0): the member snapshot MADP's rule engine reads
// (admin.support.status) and the approved fixes it may ask for (admin.support.actions). MADP decides with fixed rules,
// checks its own limits and keeps the audit trail; this panel only reads its own records and carries out one action at
// a time, with an idempotency key so a retry never acts twice. Contact details leave masked.
//
// Everything reuses what this backend already does: the points ledger and its hold days (engagement/ledger.js), the
// redemption requests (Redemption), the payout threshold (config.points.minRedemption), profile payments
// (member/profileCredit.js), the console's reset e-mail (memberactions.js, sent only while the brand's
// email_admin_actions switch is on) and the console's marketing opt-out. This panel has no voucher e-mails to resend,
// no failed-delivery state to reopen, no fresh survey links, no contact-change links and no verification resend from
// the console: those actions answer { ok: false } and MADP hands the ticket to a person.
import mongoose from "mongoose";
import { User, Response, Survey, Reward, Redemption, ExpertVerification, Profile, SupportAutoAction } from "../model/index.js";
import { entries as ledgerEntries, balances, grant, holdFor } from "../engagement/ledger.js";
import { memberType } from "../engagement/http.js";
import { config } from "../engagement/config.js";
import { catalogue } from "../engagement/rewards.js";
import { referralsOf } from "../engagement/referrals.js";
import { settleProfilesFor } from "../member/profileCredit.js";
import { profilePoints } from "../member/profilePoints.js";
import profileController from "../controller/Profile.js";
import { withRequest } from "../utils/requestContext.js";
import { resetPassword, SWITCH } from "./memberactions.js";
import { marketingOptOut } from "./members.js";
import { maskEmail } from "./mask.js";
import { AdminError } from "./http.js";

export const ACTION_CODES = ["RESEND_VOUCHER", "REOPEN_REDEMPTION", "CREDIT_POINTS", "CREDIT_BONUS", "SEND_RESET_LINK", "SEND_CHANGE_CONTACT_LINK", "RESEND_OTP", "SEND_FRESH_SURVEY_LINK", "UNSUBSCRIBE_EMAILS"];
const DAY = 86_400_000;
const PROFESSIONAL = ["hcp", "healthcare professional", "doctor", "physician"];
const isId = (v) => /^[a-f0-9]{24}$/i.test(String(v || ""));
const oid = (v) => new mongoose.Types.ObjectId(String(v));
const live = { isDeleted: { $ne: true } };
const iso = (d) => (d ? new Date(d).toISOString() : null);
const clip = (v, n) => (v == null ? null : String(v).slice(0, n));
const slugOf = (s) => String(s ?? "").trim().toLowerCase();
const isDuplicate = (e) => e && (e.code === 11000 || /E11000|duplicate key/i.test(String(e.message || "")));
const statusOf = (u) => String(u.memberStatus || "active").toLowerCase();

/** This panel's response statuses in the words of MADP's rules (complete, screened_out, over_quota, incomplete...). */
export function surveyStatus(s) {
    const v = String(s || "").toLowerCase();
    if (v === "complete" || v === "completed") return "complete";
    if (v === "terminate" || v === "terminated") return "screened_out";
    if (v === "overquota" || v === "over_quota") return "over_quota";
    if (v === "quality" || v === "quality_fail" || v === "rejected") return "quality_fail";
    if (v === "invited") return "invited";
    return "incomplete";
}

/** Redemption request statuses in MADP's words: requested / processing / approved / sent / rejected / cancelled. */
export function redemptionStatus(s) {
    return { requested: "requested", guardian_pending: "processing", approved: "approved", fulfilled: "sent", rejected: "rejected", cancelled: "cancelled" }[s] || String(s || "");
}

async function loadMember(origin, id) {
    if (!isId(id)) throw new AdminError("not_found", "Member not found", 404);
    const u = await User.collection.findOne({ _id: oid(id), origin, ...live });
    if (!u) throw new AdminError("not_found", "Member not found", 404);
    return u;
}

const supportKey = (slug) => `support:survey:${slugOf(slug)}`;

/** Profiles of the member's segment: completion as the member's Profiles page counts it, and what is still unpaid. */
async function profileState(u, origin) {
    const category = slugOf(u.category);
    const req = { user: { _id: String(u._id), category }, origin, headers: {} };
    const [profiles, status, rewards, responses] = await Promise.all([
        Profile.find({ origin, isActive: true, ...live, ...(category ? { category } : {}) }).select("slug name points pages isPrimary").lean(),
        withRequest(req, async () => { profileController.request = req; return profileController.status(); }).catch(() => ({})),
        Reward.find({ user: u._id, origin, category: "profile" }).select("key points").lean(),
        Response.find({ user: u._id, origin, status: "complete" }).select("survey.slug points").lean(),
    ]);
    const map = status && !Array.isArray(status) ? status : {};
    const paid = new Set(rewards.map((r) => r.key));
    const bySurvey = new Set(responses.filter((r) => Number(r.points) > 0).map((r) => slugOf(r?.survey?.slug)));
    const rows = profiles.map((p) => ({ slug: slugOf(p.slug), name: p.name || p.slug, completion: Number(map[p.slug] ?? map[slugOf(p.slug)]) || 0, points: profilePoints(p) }));
    const owed = rows.filter((r) => r.completion >= 100 && r.points > 0 && !paid.has(`profile:${r.slug}`) && !bySurvey.has(r.slug));
    return {
        owed,
        view: {
            completion_pct: rows.length ? Math.floor(rows.reduce((a, r) => a + Math.min(100, r.completion), 0) / rows.length) : 100,
            pending_sections: rows.filter((r) => r.completion < 100).map((r) => clip(r.name, 80)).slice(0, 40),
            bonus_eligible: owed.length > 0,
            bonus_credited: rewards.length > 0,
            bonus_points: owed.reduce((a, r) => a + r.points, 0) || null,
        },
    };
}

async function surveyView(u, origin, ref, holdDays) {
    const slug = slugOf(ref);
    if (!slug) return null;
    const [response, survey, extra] = await Promise.all([
        Response.collection.findOne({ user: u._id, origin, "survey.slug": slug, ...live }),
        Survey.collection.findOne({ origin, slug, ...live }),
        Reward.collection.findOne({ user: u._id, origin, key: supportKey(slug) }),
    ]);
    if (!response && !survey) return null;
    const status = response ? surveyStatus(response.status) : "not_started";
    const st = String(survey?.status || "").toLowerCase();
    return {
        survey_ref: clip(slug, 40),
        status,
        open: survey ? ["active", "live"].includes(st) && !(survey.active?.to && new Date(survey.active.to).getTime() < Date.now()) : false,
        completed_at: status === "complete" ? iso(response.timeline?.end || response.updatedAt) : null,
        points_expected: survey ? Number(survey.points) || 0 : response ? Number(response.points) || 0 : null,
        points_credited: (status === "complete" ? Number(response.points) || 0 : 0) + (Number(extra?.points) || 0),
        // the brand's points hold: survey points clear after this many days
        validation_days: holdDays,
        consolation_points: 0,
        fresh_link_count: null,
    };
}

async function redemptionView(u, origin, ref) {
    const want = String(ref || "").trim();
    const q = want ? { user: u._id, origin, $or: [{ reference: want }, ...(isId(want) ? [{ _id: oid(want) }] : [])] } : null;
    if (!q) return null;
    const r = await Redemption.findOne(q).lean();
    if (!r) return null;
    const amount = r.item?.value != null ? `${r.item.value}${r.item.currency ? ` ${r.item.currency}` : ""}` : `${r.points} points`;
    return {
        redemption_ref: clip(r.reference, 40),
        status: redemptionStatus(r.status),
        requested_at: iso(r.createdAt),
        sent_at: iso(r.fulfilledAt),
        method: clip(r.payout?.method || r.item?.title || null, 80),
        amount: clip(amount, 40),
        sent_to: clip(r.payout?.masked || null, 190),
        processing_days: null,
        resend_count: 0,
        fail_reason: null,
    };
}

async function referralView(u, origin) {
    const list = await referralsOf(u, origin).catch(() => []);
    if (!list.length) return null;
    const first = list[0];
    const bonus = await Reward.collection.find({ user: u._id, origin, category: "referral" }).toArray();
    return { status: first.stage, referee_completed: Boolean(first.firstSurveyAt), bonus_credited: bonus.length > 0, bonus_points: bonus.reduce((a, r) => a + (Number(r.points) || 0), 0) || null };
}

/** GET /support/members/:id/snapshot?survey_ref=&redemption_ref= */
export async function snapshot(origin, id, q = {}) {
    const u = await loadMember(origin, id);
    const hold = await holdFor(u, origin).catch(() => null);
    const holdDays = hold ? Number(hold.days) || 0 : 0;
    const [list, survey, redemption, profile, referral, expert, invites, cat] = await Promise.all([
        ledgerEntries(u, origin).catch(() => []),
        surveyView(u, origin, q.survey_ref, holdDays),
        redemptionView(u, origin, q.redemption_ref),
        profileState(u, origin),
        referralView(u, origin),
        ExpertVerification.collection.findOne({ user: u._id, origin }),
        Response.collection.countDocuments({ user: u._id, origin, createdAt: { $gte: new Date(Date.now() - 30 * DAY) }, ...live }),
        catalogue(u, origin).catch(() => ({ items: [] })),
    ]);
    const since = Date.now() - 90 * DAY;
    const status = statusOf(u);
    const isHcp = PROFESSIONAL.includes(slugOf(u.category));
    const threshold = Number(config().points.minRedemption) || null;
    return {
        member_id: String(u._id),
        first_name: clip(u.name?.first, 80),
        country: clip(u.address?.[0]?.country ? String(u.address[0].country).toUpperCase() : null, 8),
        language: "en",
        account_status: status,
        fraud_flag: ["banned", "blocked", "fraud"].includes(status) || u.fraudFlag === true,
        email_verified: u.isVerified?.email === "verified",
        email_masked: u.mail ? maskEmail(u.mail) : null,
        is_hcp: isHcp,
        points_balance: balances(list).available,
        redeem_threshold: threshold,
        currency: null,
        last_otp_at: null,
        invitations_30d: invites,
        profile: profile.view,
        survey,
        redemption,
        ledger_90d: list
            .filter((e) => e.at && new Date(e.at).getTime() >= since)
            .slice(0, 100)
            .map((e) => ({ date: iso(e.at), points: Number(e.points) || 0, reason_code: clip(e.type || e.source, 60), reason: clip(e.name || null, 200) })),
        referral,
        hcp: isHcp || expert ? { verification_status: expert ? ({ requested: "pending", declined: "rejected" }[expert.status] || expert.status) : null, expected_by: null, reject_reason: null, payment_days: null } : null,
        reward_options: (cat.items || []).map((x) => clip(x.title, 80)).filter(Boolean).slice(0, 30),
        min_redemption: threshold,
    };
}

// ---- actions ---------------------------------------------------------------------------------------------------

const NOT_HERE = {
    RESEND_VOUCHER: "This panel has no voucher e-mail to send again: the rewards team checks the payout",
    REOPEN_REDEMPTION: "A redemption here is never in a failed state that can be reopened: the rewards team decides",
    SEND_FRESH_SURVEY_LINK: "This panel has no fresh survey links: the member opens the survey from the dashboard",
    SEND_CHANGE_CONTACT_LINK: "The member changes their e-mail in Settings on this panel; there is no link to send",
    RESEND_OTP: "The console has no verification resend on this panel: the member uses Resend on the sign-in page",
};

async function creditSurvey(u, origin, b) {
    const slug = slugOf(b.ref);
    if (!slug) return { ok: false, detail: "No survey named" };
    const response = await Response.collection.findOne({ user: u._id, origin, "survey.slug": slug, ...live });
    // Only a survey the panel has a completion record for is ever credited.
    if (!response || surveyStatus(response.status) !== "complete") return { ok: false, detail: "The panel has no completion record for this survey" };
    const survey = await Survey.collection.findOne({ origin, slug, ...live });
    const have = await Reward.collection.findOne({ user: u._id, origin, key: supportKey(slug) });
    if (have) return { ok: false, detail: "This survey was already credited by support" };
    const owed = (survey ? Number(survey.points) || 0 : 0) - (Number(response.points) || 0);
    const points = Math.min(Number(b.value) || 0, owed);
    if (points <= 0) return { ok: false, detail: "Nothing is owed for this survey" };
    // the ledger's own grant(): its unique key pays this survey once, even if two calls race
    await grant(u, origin, { category: "bonus", key: supportKey(slug), name: `Survey points: ${clip(survey?.name || response.survey?.name || slug, 120)}`, points, remarks: `Support ticket ${b.ticket_no}` });
    return { ok: true, detail: `Credited ${points} points for survey ${slug}`, value: points };
}

async function creditProfileBonus(u, origin, b) {
    const { owed } = await profileState(u, origin);
    const total = owed.reduce((a, r) => a + r.points, 0);
    if (!total) return { ok: false, detail: "No profile points are owed" };
    if (total > (Number(b.value) || 0)) return { ok: false, detail: `${total} profile points are owed, more than this action allows` };
    // the same settlement the member's own points screens run: pays each completed profile once
    await settleProfilesFor(u, origin);
    const paid = await Reward.collection.find({ user: u._id, origin, key: { $in: owed.map((r) => `profile:${r.slug}`) } }).toArray();
    const credited = paid.reduce((a, r) => a + (Number(r.points) || 0), 0);
    return credited > 0 ? { ok: true, detail: `Credited ${credited} profile points`, value: credited } : { ok: false, detail: "The profiles could not be paid" };
}

async function sendReset(u, origin, b) {
    if (memberType(u) === "teen") return { ok: false, detail: "Teen account: a person handles this" };
    try {
        const r = await resetPassword(origin, String(u._id), `Automated support, ticket ${b.ticket_no}`);
        if (!r.sent) return { ok: false, detail: `Not sent: the ${SWITCH} switch is off for this brand` };
        return { ok: true, detail: "Password reset link sent" };
    } catch (e) {
        return { ok: false, detail: clip(e?.message || "Not sent", 300) };
    }
}

async function unsubscribe(u, origin, b, actor) {
    await marketingOptOut(origin, String(u._id), `Automated support, ticket ${b.ticket_no}`, actor || "support");
    return { ok: true, detail: "Marketing e-mails switched off" };
}

async function run(u, origin, b, actor) {
    if (NOT_HERE[b.action_code]) return { ok: false, detail: NOT_HERE[b.action_code] };
    const status = statusOf(u);
    if (b.action_code !== "UNSUBSCRIBE_EMAILS" && status !== "active") return { ok: false, detail: `The account is ${status}` };
    switch (b.action_code) {
        case "CREDIT_POINTS": return creditSurvey(u, origin, b);
        case "CREDIT_BONUS": return creditProfileBonus(u, origin, b);
        case "SEND_RESET_LINK": return sendReset(u, origin, b);
        case "UNSUBSCRIBE_EMAILS": return unsubscribe(u, origin, b, actor);
        default: return { ok: false, detail: "Unknown action" };
    }
}

/** Checks the body of POST /support/actions; anything outside the approved list is refused. */
export function parseAction(b = {}) {
    if (!ACTION_CODES.includes(b.action_code)) throw new AdminError("invalid_value", `action_code is one of ${ACTION_CODES.join(", ")}`, 422);
    const key = String(b.idempotency_key || "");
    if (!key || key.length > 200) throw new AdminError("invalid_value", "idempotency_key is required", 422);
    if (!isId(b.member_id)) throw new AdminError("not_found", "Member not found", 404);
    const value = b.value == null ? null : Number(b.value);
    if (value !== null && (!Number.isInteger(value) || value < 0 || value > 100000)) throw new AdminError("invalid_value", "value is a whole number of points", 422);
    if (["CREDIT_POINTS", "CREDIT_BONUS"].includes(b.action_code) && !value) throw new AdminError("invalid_value", "value is required for a credit", 422);
    return { action_code: b.action_code, member_id: String(b.member_id), ref: clip(b.ref || "", 40), value, reason: clip(b.reason || "", 200), ticket_no: clip(b.ticket_no || "", 24), idempotency_key: key };
}

/** POST /support/actions: one approved action, once per idempotency key (a repeat returns the first result). */
export async function action(origin, body, actor) {
    const b = parseAction(body);
    const u = await loadMember(origin, b.member_id);
    await SupportAutoAction.init(); // the unique key index must exist before the first claim
    const claim = { origin, key: b.idempotency_key, actionCode: b.action_code, user: u._id, ref: b.ref, value: b.value, ticketNo: b.ticket_no, reason: b.reason, actor: String(actor || ""), state: "running" };
    try {
        await SupportAutoAction.collection.insertOne({ ...claim, isActive: true, isDeleted: false, createdAt: new Date(), updatedAt: new Date() });
    } catch (e) {
        if (!isDuplicate(e)) throw e;
        const first = await SupportAutoAction.collection.findOne({ origin, key: b.idempotency_key });
        if (first?.state === "done") return { ...first.result, repeated: true };
        return { ok: false, detail: "This action is still running", repeated: true };
    }
    let result;
    try {
        result = await run(u, origin, b, actor);
    } catch (e) {
        result = { ok: false, detail: clip(`The panel could not do this: ${e?.message || "error"}`, 500) };
    }
    const out = { ok: result.ok === true, detail: clip(result.detail, 500) || undefined, ...(result.value ? { value: result.value } : {}) };
    await SupportAutoAction.collection.updateOne({ origin, key: b.idempotency_key }, { $set: { state: "done", result: out, updatedAt: new Date() } });
    return out;
}
