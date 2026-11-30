// Ticket desk (super admin spec, step 3b), one brand at a time. Uses the existing SupportTicket / SupportComment /
// SupportActions collections, so the member's Support and Messages pages show agent replies as they do today.
// A reply from the console never sends an e-mail (e-mail stays behind the switches); the member sees it in the portal.
// An internal note (type "note") is never shown to the member.
import mongoose from "mongoose";
import { SupportTicket, SupportComment, SupportActions, User } from "../model/index.js";
import { maskEmail, maskPhone } from "./mask.js";
import { AdminError } from "./http.js";

const oid = (v) => new mongoose.Types.ObjectId(String(v));
const isId = (v) => /^[a-f0-9]{24}$/i.test(String(v || ""));
export const STATUSES = ["new", "open", "pending", "resolved", "closed"];
export const PRIORITIES = ["low", "normal", "high", "urgent"];
const esc = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const yes = (v) => v === "1" || v === 1 || v === true;
// "delete my account", "close my account", "remove my data": the desk tags these so they go to a data request.
const DELETION = /\b(delete|deleting|close|closing|remove|deactivate|cancel)\b[^.]{0,40}\b(account|profile|data|membership)\b|\bunsubscribe\b/i;
const OPEN = ["new", "open", "pending"];
const OVERDUE_HOURS = 48;
const norm = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** A ticket row. E-mail and phone are full only when MADP asks (`full`, admins with pii.view; MADP logs it). */
const view = (t, member, full = false) => ({
    id: String(t._id), no: t.ticketNo, subject: t.subject || "", category: t.category || "", department: t.department || "",
    priority: t.priority || "normal", status: t.status || "new", assignedTo: t.assignedTo || null,
    from: {
        name: t.issueRaisedBy?.name || "",
        email: full ? t.issueRaisedBy?.email || "" : maskEmail(t.issueRaisedBy?.email || ""),
        phone: member?.phone ? (full ? member.phone : maskPhone(member.phone)) : null,
    },
    preview: String(t.description || "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 160),
    tags: DELETION.test(`${t.subject || ""} ${t.description || ""}`) ? ["account_deletion"] : [],
    overdue: OPEN.slice(0, 2).includes(t.status || "new") && Date.now() - new Date(t.createdAt).getTime() > OVERDUE_HOURS * 36e5,
    member: member ? { id: String(member._id), segment: String(member.category || "").includes("minor") ? "teen" : member.category } : null,
    createdAt: t.createdAt, updatedAt: t.updatedAt,
    ageHours: Math.round((Date.now() - new Date(t.createdAt).getTime()) / 36e5),
});

async function membersByEmail(origin, emails) {
    const rows = await User.find({ origin, mail: { $in: [...new Set(emails.filter(Boolean).map((e) => String(e).toLowerCase()))] } }).select("mail phone category").lean();
    return new Map(rows.map((u) => [String(u.mail).toLowerCase(), u]));
}

export async function list(origin, { status, priority, assignedTo, q, noTeens, full, tag, page = 1 } = {}) {
    const query = { origin, isDeleted: { $ne: true } };
    if (status === "open_all") query.status = { $nin: ["resolved", "closed"] };
    else if (status === "overdue") Object.assign(query, { status: { $in: [null, "new", "open"] }, createdAt: { $lt: new Date(Date.now() - OVERDUE_HOURS * 36e5) } });
    else if (STATUSES.includes(status)) query.status = status;
    if (PRIORITIES.includes(priority)) query.priority = priority;
    if (assignedTo === "none") query.assignedTo = { $in: [null, ""] };
    else if (assignedTo) query.assignedTo = String(assignedTo).toLowerCase();
    if (q) {
        const r = { $regex: esc(String(q).slice(0, 80)), $options: "i" };
        query.$or = [{ subject: r }, { ticketNo: r }, { "issueRaisedBy.email": r }, { "issueRaisedBy.name": r }];
    }
    // Account-deletion requests are found in the query itself, so the filter covers every page, not only this one.
    if (tag === "account_deletion") query.$and = [...(query.$and || []), { $or: [{ subject: DELETION }, { description: DELETION }] }];
    const p = Math.max(1, Number(page) || 1);
    let [rows, total] = await Promise.all([
        SupportTicket.find(query).sort({ createdAt: -1 }).skip((p - 1) * 50).limit(50).lean(),
        SupportTicket.countDocuments(query),
    ]);
    const byMail = await membersByEmail(origin, rows.map((t) => t.issueRaisedBy?.email));
    let items = rows.map((t) => view(t, byMail.get(String(t.issueRaisedBy?.email || "").toLowerCase()), yes(full)));
    if (noTeens) items = items.filter((i) => i.member?.segment !== "teen");
    // Possible duplicate: another open ticket from the same person with the same subject, opened earlier.
    const firstOf = new Map();
    const open = await SupportTicket.find({ origin, isDeleted: { $ne: true }, status: { $in: [null, ...OPEN] }, "issueRaisedBy.email": { $in: [...new Set(rows.map((t) => t.issueRaisedBy?.email).filter(Boolean))] } })
        .select("ticketNo subject issueRaisedBy.email createdAt").sort({ createdAt: 1 }).lean();
    for (const o of open) {
        const k = `${String(o.issueRaisedBy?.email).toLowerCase()}|${norm(o.subject)}`;
        if (!firstOf.has(k)) firstOf.set(k, o.ticketNo);
    }
    for (let i = 0; i < items.length; i++) {
        const t = rows.find((r) => String(r._id) === items[i].id);
        const first = firstOf.get(`${String(t.issueRaisedBy?.email || "").toLowerCase()}|${norm(t.subject)}`);
        if (first && first !== t.ticketNo && OPEN.includes(items[i].status)) {
            items[i].tags = [...items[i].tags, "duplicate"];
            items[i].duplicateOf = first;
        }
    }
    if (tag === "duplicate") items = items.filter((i) => i.tags.includes(String(tag)));
    const match = { origin, isDeleted: { $ne: true } };
    const counts = Object.fromEntries((await SupportTicket.aggregate([{ $match: match }, { $group: { _id: { $ifNull: ["$status", "new"] }, n: { $sum: 1 } } }])).map((r) => [r._id, r.n]));
    const dayStart = new Date(); dayStart.setUTCHours(0, 0, 0, 0);
    const [overdue, resolvedToday, accountDeletion] = await Promise.all([
        SupportTicket.countDocuments({ ...match, status: { $in: [null, "new", "open"] }, createdAt: { $lt: new Date(Date.now() - OVERDUE_HOURS * 36e5) } }),
        SupportTicket.countDocuments({ ...match, status: { $in: ["resolved", "closed"] }, updatedAt: { $gte: dayStart } }),
        SupportTicket.countDocuments({ ...match, status: { $nin: ["resolved", "closed"] }, $or: [{ subject: DELETION }, { description: DELETION }] }),
    ]);
    return { items, total, page: p, pageSize: 50, counts, summary: { overdue, resolvedToday, accountDeletion, overdueHours: OVERDUE_HOURS } };
}

async function find(origin, id) {
    if (!isId(id)) throw new AdminError("not_found", "Ticket not found", 404);
    const t = await SupportTicket.findOne({ _id: oid(id), origin, isDeleted: { $ne: true } }).lean();
    if (!t) throw new AdminError("not_found", "Ticket not found", 404);
    return t;
}

export async function get(origin, id, { full } = {}) {
    const t = await find(origin, id);
    const member = (await membersByEmail(origin, [t.issueRaisedBy?.email])).get(String(t.issueRaisedBy?.email || "").toLowerCase());
    const [comments, actions] = await Promise.all([
        SupportComment.find({ origin, ticketNo: t.ticketNo, isDeleted: { $ne: true } }).select("+created.By").sort({ createdAt: 1 }).lean(),
        SupportActions.find({ origin, ticketNo: t.ticketNo }).sort({ createdAt: 1 }).lean(),
    ]);
    return {
        ...view(t, member, yes(full)),
        description: t.description || "",
        attachments: t.attachments || [],
        conversation: comments.map((c) => ({ id: String(c._id), type: c.type || "reply", by: c.author?.kind || (member && String(c.created?.By || "") === String(member._id) ? "member" : "team"), name: c.author?.name || null, message: c.message || "", attachments: c.attachments || [], at: c.createdAt })),
        history: actions.map((a) => ({ action: a.action, by: a.createdBy, at: a.createdAt })),
    };
}

/** A reply the member sees in the portal (no e-mail), or an internal note they never see. */
export async function reply(origin, id, { message, internal = false, agentName, status } = {}, actor) {
    const t = await find(origin, id);
    const text = String(message || "").trim();
    if (text.length < 2 || text.length > 5000) throw new AdminError("invalid_value", "message is 2 to 5000 characters");
    const c = await SupportComment.create({ origin, ticketNo: t.ticketNo, type: internal ? "note" : "reply", message: text, author: { kind: "agent", name: String(agentName || "Support team").slice(0, 80), actor } });
    let moved = null;
    const next = status ?? (internal ? null : (["new", "open"].includes(t.status || "new") ? "pending" : null));
    if (next && next !== t.status) moved = await setStatus(origin, id, next, actor);
    await SupportActions.create({ origin, ticketNo: t.ticketNo, action: internal ? "note" : "reply", createdBy: actor });
    return { id: String(c._id), internal: Boolean(internal), emailSent: false, status: moved?.after?.status ?? t.status ?? "new" };
}

export async function setStatus(origin, id, status, actor) {
    if (!STATUSES.includes(status)) throw new AdminError("invalid_value", `status is one of ${STATUSES.join(", ")}`);
    const t = await find(origin, id);
    if ((t.status || "new") === status) return { before: { status }, after: { status } };
    await SupportTicket.updateOne({ _id: t._id, origin }, { $set: { status }, $push: { updateTimeline: { status, updatedBy: actor, updatedAt: new Date() } } });
    await SupportActions.create({ origin, ticketNo: t.ticketNo, action: `status:${status}`, createdBy: actor });
    return { before: { status: t.status || "new" }, after: { status } };
}

export async function update(origin, id, { priority, assignedTo, category } = {}, actor) {
    const t = await find(origin, id);
    const set = {};
    if (priority !== undefined) { if (!PRIORITIES.includes(priority)) throw new AdminError("invalid_value", `priority is one of ${PRIORITIES.join(", ")}`); set.priority = priority; }
    if (assignedTo !== undefined) set.assignedTo = assignedTo ? String(assignedTo).toLowerCase().slice(0, 120) : "";
    if (category !== undefined) set.category = String(category || "").toLowerCase().slice(0, 60);
    if (!Object.keys(set).length) throw new AdminError("invalid_value", "Nothing to change");
    const before = Object.fromEntries(Object.keys(set).map((k) => [k, t[k] ?? null]));
    await SupportTicket.updateOne({ _id: t._id, origin }, { $set: set });
    await SupportActions.create({ origin, ticketNo: t.ticketNo, action: `update:${Object.keys(set).join(",")}`, createdBy: actor });
    return { before, after: set };
}
