// "We have your request" e-mails for a new support ticket (issue #238, Dec 2026).
//
// Before this, a ticket raised on the member Help page while MADP's help desk was on (member/helpdesk.js) sent no
// e-mail at all: the panel handed it to MADP, and MADP only e-mails its automated answer once its own SMTP and
// sending switches are on. A ticket on the panel's own support API (PUT /api/v1/support) did send mails, but every
// failure was silent, so a missing mail account looked like "nothing happens".
//
// Now both paths send the member the same "ticket received" mail (mailer support/ticket-created-user), and every
// failure is logged with the reason. The team mail (support/ticket-created-team) goes to the panel's admin, root and
// agent users plus SUPPORT_TEAM_EMAILS (comma separated, optional) for the panel's own tickets. Help desk tickets reach
// the team through MADP (Ticket desk, Needs a person and its team alerts), so the panel does not mail the team for them.
// Never throws: a mail problem never loses or fails the ticket.
import { getMailer, sendMail, mailOk, fsLogger } from "../utils/index.js";
import { User } from "../model/index.js";

const SUBJECT_CREATED = "My Frequent Rewards: Support Ticket Created";
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const log = (what, extra) => {
    try { fsLogger.Log(what, extra); } catch { /* logging never breaks a ticket */ }
    console.log(what, JSON.stringify(extra));
};

/** The extra team addresses from SUPPORT_TEAM_EMAILS, checked and lower case. */
export function teamExtras(env = process.env) {
    return String(env.SUPPORT_TEAM_EMAILS || "").split(",").map((s) => s.trim().toLowerCase()).filter((s) => EMAIL.test(s));
}

/** Everyone on the support team for this brand: admin/root/agent users of the origin plus SUPPORT_TEAM_EMAILS. */
export async function teamAddresses(origin, env = process.env) {
    const rows = await User.collection
        .find({ origin, role: { $in: ["admin", "root", "agent"] }, isDeleted: { $ne: true } }, { projection: { mail: 1 } })
        .toArray()
        .catch(() => []);
    return [...new Set([...rows.map((u) => String(u.mail || "").trim().toLowerCase()).filter((m) => EMAIL.test(m)), ...teamExtras(env)])];
}

async function one(origin, to, subject, category, template, data, ticketNo) {
    const mailer = await getMailer(category, template, data);
    const sent = await sendMail({ origin, "content-type": "application/json" }, to, subject, mailer?.data);
    const ok = mailOk(sent, mailer);
    if (!ok) log("support ticket mail not sent", { origin, template, ticketNo, status: sent?.status, error: sent?.data?.error || sent?.data?.message || mailer?.data?.error || null });
    return ok;
}

// Help desk tickets whose "received" mail already went (MADP answers a retried request with the same ticket number).
const mailed = new Set();
const MAILED_MAX = 2000;

/**
 * The mails for a new ticket. `user` is { name, email }, `data` has at least ticketNo and subject.
 * `team: false` mails the member only; `member: false` the team only. Answers { member: bool, team: number of team mails sent }.
 */
export async function ticketCreated(origin, { user, data, team = true, member = true, env = process.env } = {}) {
    const out = { member: false, team: 0 };
    try {
        if (!member) { /* the website's public forms: never mail the address a visitor typed */ }
        else if (user?.email && EMAIL.test(String(user.email))) {
            out.member = await one(origin, String(user.email), SUBJECT_CREATED, "support", "ticket-created-user", { user, data }, data?.ticketNo);
        } else log("support ticket mail not sent", { origin, template: "ticket-created-user", ticketNo: data?.ticketNo, error: "the member has no e-mail address" });
        if (team) {
            const list = await teamAddresses(origin, env);
            if (!list.length) log("support ticket team mail not sent", { origin, ticketNo: data?.ticketNo, error: "no team address: add admin/agent users or SUPPORT_TEAM_EMAILS" });
            for (const to of list) if (await one(origin, to, SUBJECT_CREATED, "support", "ticket-created-team", { user, data }, data?.ticketNo)) out.team += 1;
        }
    } catch (e) {
        log("support ticket mail failed", { origin, ticketNo: data?.ticketNo, error: e?.message });
    }
    return out;
}

/** The member's "received" mail for a ticket MADP's help desk accepted; once per ticket, none when it joined an open one. */
export async function helpdeskTicketCreated(origin, member, created, { category, subCategory } = {}) {
    const no = String(created?.ticket_no || "");
    if (!no || created?.merged) return { member: false, team: 0, skipped: true };
    const key = `${origin}|${no}`;
    if (mailed.has(key)) return { member: false, team: 0, skipped: true };
    if (mailed.size >= MAILED_MAX) mailed.delete(mailed.values().next().value);
    mailed.add(key);
    const first = String(member?.name?.first || "").trim();
    const name = [first, String(member?.name?.last || "").trim()].filter(Boolean).join(" ") || "Member";
    const subject = [category, subCategory].filter(Boolean).join(": ") || "Support request";
    return ticketCreated(origin, { user: { name, email: String(member?.mail || "").toLowerCase() }, data: { ticketNo: no, subject }, team: false });
}

export function _resetMailed() { mailed.clear(); }
