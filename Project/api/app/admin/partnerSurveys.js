// Partner survey cards (MADP Panel API Contract 1.15.0, admin.partner_surveys).
//
// A partner's survey (Supply360) has one personal link per member, so it can't be a Survey record, which has one link
// for everybody. MADP decides who gets which survey and sends one card per member here. The card is listed with the
// member's other surveys on the Surveys page and opens their own link. How it ended comes from MADP too, never from the
// member's browser, and points are added only by a "complete" from MADP (an admin approved them there).
//
// The panel's own surveys (Survey, Response, invitations, points) work exactly as before. A card that ended is written
// as one Response (its _id is the card's _id, so it can only exist once): the member sees it in their history, and the
// points go through the panel's usual points code.
import mongoose from "mongoose";
import { PartnerSurvey, Response, User } from "../model/index.js";
import { AdminError } from "./http.js";
import { query as audienceQuery } from "./audiences.js";
import { teensAllowed } from "./teens.js";

export const MAX_ITEMS = 200;
const PREFIX = "ps-";
const OPEN = ["open", "started"];
const ENDED = ["complete", "terminate", "overquota"];
const FINAL = [...ENDED, "rejected"];
const STATUSES = [...OPEN, "review", ...FINAL, "withdrawn"];
const oid = (v) => new mongoose.Types.ObjectId(String(v));
const isId = (v) => /^[a-f0-9]{24}$/i.test(String(v || ""));

const whole = (v, max) => {
    const n = Number(v ?? 0);
    return Number.isInteger(n) && n >= 0 && n <= max ? n : null;
};

/** One item of MADP's list, checked. Answers { reason } when it can't be used. */
function clean(i) {
    const key = String(i?.key ?? "").trim();
    if (!key || key.length > 64) return { reason: "bad_key" };
    if (!isId(i.memberId)) return { key, reason: "bad_member" };
    if (!STATUSES.includes(i.status)) return { key, reason: "bad_status" };
    const name = String(i.name ?? "").trim();
    if (name.length < 2 || name.length > 160) return { key, reason: "bad_name" };
    const minutes = whole(i.minutes, 600), points = whole(i.points, 100000);
    if (minutes === null) return { key, reason: "bad_minutes" };
    if (points === null) return { key, reason: "bad_points" };
    const link = String(i.link ?? "");
    if (OPEN.includes(i.status)) {
        let u = null;
        try { u = new URL(link); } catch { /* not a link */ }
        if (!u || u.protocol !== "https:" || link.length > 2000) return { key, reason: "bad_link" };
    }
    const closesAt = i.closesAt ? new Date(i.closesAt) : null;
    if (closesAt && Number.isNaN(closesAt.getTime())) return { key, reason: "bad_closes_at" };
    return { key, memberId: String(i.memberId), status: i.status, teen: i.teen === true, set: { name, minutes, points, link, closesAt } };
}

/** What a card becomes: a card never goes back from started to open, or from finished to open. */
function nextStatus(card, wanted) {
    if (wanted === "open" && card.startedAt) return card.status === "review" ? "review" : "started";
    if (wanted === "started" && card.status === "review") return "review";
    return wanted;
}

/** Create, change, withdraw or end cards. Each item answers for itself, and the same list can be sent again safely. */
export async function upsert(origin, body = {}) {
    const project = String(body.project ?? "").trim();
    if (!project || project.length > 120) throw new AdminError("invalid_value", "project is 1 to 120 characters");
    if (!Array.isArray(body.items) || !body.items.length || body.items.length > MAX_ITEMS)
        throw new AdminError("invalid_value", `items is a list of 1 to ${MAX_ITEMS} cards`);
    const items = body.items.map(clean);
    const ids = [...new Set(items.filter((i) => !i.reason).map((i) => i.memberId))].map(oid);
    const { q } = await audienceQuery(origin, {});
    const [known, active] = await Promise.all([
        User.find({ _id: { $in: ids }, origin }).select("_id category").lean(),
        User.find({ ...q, _id: { $in: ids } }).select("_id").lean(),
    ]);
    const has = (rows) => new Set(rows.map((r) => String(r._id)));
    const minors = known.filter((u) => /minor|teen/i.test(String(u.category || ""))).map((u) => String(u._id));
    const members = { known: has(known), active: has(active), minors: new Set(minors), teens: minors.length ? await teensAllowed(origin, minors) : new Set() };
    const results = [];
    for (const item of items) results.push(item.reason ? { key: item.key || "", ok: false, reason: item.reason } : await save(origin, project, item, members));
    return { results };
}

async function save(origin, project, item, members) {
    const no = (reason, status) => ({ key: item.key, ok: false, ...(status ? { status } : {}), reason });
    let card = await PartnerSurvey.findOne({ origin, key: item.key }).lean();
    if (!card) {
        if (item.status === "withdrawn") return { key: item.key, ok: true, status: "withdrawn" };
        if (!members.known.has(item.memberId)) return no("unknown_member");
        // only an active member gets a new survey; how one ended is still recorded for a member who left since
        if (OPEN.includes(item.status) && !members.active.has(item.memberId)) return no("member_not_active");
        // under 18: only a survey MADP sends as a teen survey (an admin approved it there), with the parent's active permission
        if (OPEN.includes(item.status) && members.minors.has(item.memberId) && !(item.teen && members.teens.has(item.memberId))) return no("teen_not_allowed");
        if (item.teen && !members.minors.has(item.memberId)) return no("not_a_teen");
        try {
            await PartnerSurvey.create({ origin, key: item.key, user: oid(item.memberId), project, ...item.set, status: "open" });
        } catch (e) {
            if (e?.code !== 11000) throw e; // the same list sent twice at once: the other call made it
        }
        card = await PartnerSurvey.findOne({ origin, key: item.key }).lean();
    }
    if (String(card.user) !== item.memberId || card.project !== project) return no("other_member", card.status);
    if (FINAL.includes(card.status)) {
        if (card.status !== item.status) return no(`already_${card.status}`, card.status);
        await settle(card); // finishes a call that stopped half way; does nothing the second time
        return { key: item.key, ok: true, status: card.status };
    }
    const status = nextStatus(card, item.status);
    const now = new Date();
    const upd = await PartnerSurvey.findOneAndUpdate(
        // the status read above: a member who started the survey just now is not set back to "open"
        { _id: card._id, status: card.status },
        {
            $set: {
                ...item.set, status,
                ...(status === "started" && !card.startedAt ? { startedAt: now } : {}),
                ...(FINAL.includes(status) ? { endedAt: now } : {}),
            },
        },
        { new: true },
    ).lean();
    if (!upd) return no("busy", card.status);
    await settle(upd);
    return { key: item.key, ok: true, status: upd.status };
}

/** An ended card becomes one Response: 0 points unless MADP said "complete". Safe to run again. */
async function settle(card) {
    if (!ENDED.includes(card.status)) return;
    const points = card.status === "complete" ? card.points : 0;
    try {
        await Response.updateOne(
            { _id: card._id },
            {
                $setOnInsert: {
                    origin: card.origin,
                    user: card.user,
                    survey: { name: card.name, slug: slugOf(card) },
                    timeline: { start: card.startedAt || card.endedAt, end: card.endedAt },
                    status: card.status,
                    loi: card.minutes,
                    source: "external",
                    points,
                },
            },
            { upsert: true },
        );
    } catch (e) {
        if (e?.code !== 11000) throw e;
    }
}

// ---- the member's side (routes/api/Me.js) ------------------------------------------------------------------------

const slugOf = (card) => `${PREFIX}${card._id}`;
export const isPartnerSlug = (slug) => /^ps-[a-f0-9]{24}$/i.test(String(slug || ""));
const live = (now) => ({ status: { $in: OPEN }, $or: [{ closesAt: null }, { closesAt: { $gt: now } }] });

/** The member's cards that can be started or resumed now, newest first. The link is left out. */
export async function openCards(origin, user, now = new Date()) {
    const rows = await PartnerSurvey.find({ origin, user: oid(user), ...live(now) }).select("-link").sort({ createdAt: -1 }).lean();
    return rows.map((c) => ({ ...c, slug: slugOf(c) }));
}

/** The member opens their own card: it counts as started, and only now do they get the link. */
export async function start(origin, user, slug, now = new Date()) {
    if (!isPartnerSlug(slug)) throw new Error("Invalid Request");
    const mine = { _id: oid(String(slug).slice(PREFIX.length)), origin, user: oid(user), ...live(now) };
    // a teen whose parent took the permission back can't open it any more
    const who = await User.findOne({ _id: oid(user), origin }).select("category").lean();
    if (/minor|teen/i.test(String(who?.category || "")) && !(await teensAllowed(origin, [String(user)])).has(String(user))) throw new Error("This survey is closed or already completed");
    await PartnerSurvey.updateOne({ ...mine, startedAt: null }, { $set: { startedAt: now } });
    const card = await PartnerSurvey.findOneAndUpdate(mine, { $set: { status: "started" } }, { new: true }).lean();
    if (!card) throw new Error("This survey is closed or already completed");
    // the same fields as a Survey record, so the member pages open it like any partner survey
    return {
        _id: card._id, slug: slugOf(card), name: card.name, points: card.points, loi: card.minutes, source: "external",
        status: "active", link: card.link, pages: [], respID: String(card._id),
    };
}

/** The member's cards as rows of POST /me/survey. */
export async function surveyRows(origin, user, { status, source, slug } = {}) {
    if (source && source !== "external") return [];
    const rows = await openCards(origin, user);
    // without a status filter the list also holds the ended ones, for the survey history
    if (!status) {
        const ended = await PartnerSurvey.find({ origin, user: oid(user), status: { $in: ENDED } }).select("-link").sort({ endedAt: -1 }).limit(50).lean();
        rows.push(...ended.map((c) => ({ ...c, slug: slugOf(c) })));
    }
    return rows.filter((c) => !slug || c.slug === slug).map((c) => ({
        _id: c._id, name: c.name, slug: c.slug, points: c.points, loi: c.minutes, source: "external",
        createdAt: c.createdAt, status: "active", ...(ENDED.includes(c.status) ? { updatedAt: c.endedAt } : { endsAt: c.closesAt }),
        participationStatus: { open: "invited", started: "dropout" }[c.status] || c.status,
    }));
}

/** GET /me/survey counts new surveys by source: the member's cards are added to "external". */
export async function addCounts(origin, user, counts, { rewards, loi }) {
    const cards = (await openCards(origin, user)).filter((c) => c.status === "open");
    if (!cards.length) return counts;
    const ext = counts.external || { _id: "external", all: 0, highRewards: 0, short: 0, newSurveys: 0 };
    return {
        ...counts,
        external: {
            ...ext,
            all: ext.all + cards.length,
            highRewards: ext.highRewards + cards.filter((c) => c.points >= rewards).length,
            short: ext.short + cards.filter((c) => c.minutes >= loi).length,
            newSurveys: ext.newSurveys + cards.length,
        },
    };
}
