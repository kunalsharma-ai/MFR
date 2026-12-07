// Member chat, the team side (capability admin.chat, declared under contract 1.9.0). MADP's console lists the brand's member
// conversations, opens one, answers, marks it read, closes or assigns it, and starts a conversation with a member.
// Every call is signed by MADP (auth.js) and scoped to req.adminOrigin. E-mail addresses are masked unless MADP asks
// with full=1 (admins with pii.view; MADP logs it). A reply never e-mails anyone unless the brand's email_chat_reply
// switch is on (off by default); the answer says what was sent. See docs/MEMBER_CHAT_API.md.
import mongoose from "mongoose";
import { ChatThread, ChatMessage, User } from "../model/index.js";
import * as C from "../member/chat.js";
import { memberType } from "../engagement/http.js";
import { maskEmail } from "./mask.js";
import { AdminError } from "./http.js";
import { clampLimit, pageFilter, pageOf, PAGE_SORT } from "../utils/changesFeed.js";

const oid = (v) => new mongoose.Types.ObjectId(String(v));
const yes = (v) => v === "1" || v === 1 || v === true || v === "true";
const esc = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const PAGE_SIZE = 30;
const LATE_HOURS = 24;

// member/chat.js errors become admin errors
const run = async (fn) => {
    try {
        return await fn();
    } catch (e) {
        if (e instanceof C.ChatError) throw new AdminError(e.code, e.message, e.status);
        throw e;
    }
};

const memberView = (u, full) => (u ? {
    id: String(u._id),
    name: [u.name?.first, u.name?.last].filter(Boolean).join(" "),
    email: full ? u.mail || "" : maskEmail(u.mail || ""),
    segment: memberType(u),
    country: u.address?.[0]?.country || "",
    status: u.memberStatus || "active",
} : null);

const row = (t, u, full) => ({
    id: String(t._id),
    status: t.status,
    topic: t.topic || "",
    segment: t.segment,
    assignedTo: t.assignedTo || "",
    messages: t.messages || 0,
    unread: t.teamUnread || 0,
    memberUnread: t.memberUnread || 0,
    last: { at: t.lastAt, from: t.lastFrom, text: t.lastText || "" },
    // the member wrote last and nobody has answered for LATE_HOURS
    late: t.status === "open" && t.lastFrom === "member" && t.lastAt && Date.now() - new Date(t.lastAt).getTime() > LATE_HOURS * 36e5,
    member: memberView(u, full),
    createdAt: t.createdAt,
    updatedAt: t.updatedAt,
});

const USER_FIELDS = "name mail category address memberStatus";

async function findThread(origin, id) {
    if (!C.isId(id)) throw new AdminError("not_found", "Conversation not found", 404);
    const t = await ChatThread.findOne({ _id: oid(id), origin }).lean();
    if (!t) throw new AdminError("not_found", "Conversation not found", 404);
    return t;
}

/** Conversations, newest activity first. status: open|waiting|closed|all (default: open and waiting). */
export async function list(origin, { status, unread, segment, assignedTo, q, late, full, page = 1 } = {}) {
    const query = { origin, messages: { $gt: 0 } };
    if (C.STATUSES.includes(status)) query.status = status;
    else if (status !== "all") query.status = { $in: ["open", "waiting"] };
    if (yes(unread)) query.teamUnread = { $gt: 0 };
    if (["consumer", "professional", "teen"].includes(segment)) query.segment = segment;
    if (assignedTo === "none") query.assignedTo = { $in: [null, ""] };
    else if (assignedTo) query.assignedTo = String(assignedTo).toLowerCase();
    if (yes(late)) Object.assign(query, { status: "open", lastFrom: "member", lastAt: { $lt: new Date(Date.now() - LATE_HOURS * 36e5) } });
    if (q) {
        const r = { $regex: esc(String(q).slice(0, 80)), $options: "i" };
        const ids = await User.find({ origin, $or: [{ mail: r }, { "name.first": r }, { "name.last": r }] }).select("_id").limit(200).lean();
        query.$or = [{ lastText: r }, { user: { $in: ids.map((x) => x._id) } }];
    }
    const p = Math.max(1, Number.parseInt(page, 10) || 1);
    const [rows, total, counts, unreadThreads, lateCount] = await Promise.all([
        ChatThread.find(query).sort({ lastAt: -1, _id: -1 }).skip((p - 1) * PAGE_SIZE).limit(PAGE_SIZE).lean(),
        ChatThread.countDocuments(query),
        ChatThread.aggregate([{ $match: { origin, messages: { $gt: 0 } } }, { $group: { _id: "$status", n: { $sum: 1 } } }]),
        ChatThread.countDocuments({ origin, teamUnread: { $gt: 0 } }),
        ChatThread.countDocuments({ origin, status: "open", lastFrom: "member", lastAt: { $lt: new Date(Date.now() - LATE_HOURS * 36e5) } }),
    ]);
    const users = new Map((await User.find({ origin, _id: { $in: rows.map((t) => t.user) } }).select(USER_FIELDS).lean()).map((u) => [String(u._id), u]));
    return {
        items: rows.map((t) => row(t, users.get(String(t.user)), yes(full))),
        total, page: p, pageSize: PAGE_SIZE,
        summary: { ...Object.fromEntries(C.STATUSES.map((s) => [s, 0])), ...Object.fromEntries(counts.map((c) => [c._id, c.n])), unread: unreadThreads, late: lateCount, lateHours: LATE_HOURS },
    };
}

/** One conversation with a page of messages (oldest first). Reading does not mark it read: call read() for that. */
export async function get(origin, id, { before, full } = {}) {
    const t = await findThread(origin, id);
    const u = await User.findOne({ _id: t.user, origin }).select(USER_FIELDS).lean();
    const msgs = await run(() => C.page(t, before, 50));
    return { ...row(t, u, yes(full)), conversation: msgs.items, more: msgs.more };
}

/** The conversation of one member, if they have one (to open it from the member's page in the console). */
export async function forMember(origin, memberId, query = {}) {
    if (!C.isId(memberId)) throw new AdminError("not_found", "Member not found", 404);
    const t = await ChatThread.findOne({ origin, user: oid(memberId) }).select("_id").lean();
    if (!t) return { thread: null };
    return { thread: await get(origin, String(t._id), query) };
}

export async function reply(origin, id, body = {}, actor) {
    const t = await findThread(origin, id);
    const r = await run(() => C.teamSend(origin, t.user, { text: body.message ?? body.text, agentName: body.agentName, clientId: body.clientId, close: yes(body.close) }, actor));
    return { message: r.message, status: r.thread.status, duplicate: Boolean(r.duplicate), emailSent: Boolean(r.emailed?.email), pushSent: Boolean(r.emailed?.push), emailReason: r.emailed?.reason || "" };
}

/** Start (or continue) a conversation with a member from the console. */
export async function start(origin, body = {}, actor) {
    if (!C.isId(body.memberId)) throw new AdminError("invalid_value", "memberId is a member id");
    const r = await run(() => C.teamSend(origin, body.memberId, { text: body.message ?? body.text, agentName: body.agentName, clientId: body.clientId }, actor));
    return { thread: String(r.thread._id), message: r.message, status: r.thread.status, emailSent: Boolean(r.emailed?.email), pushSent: Boolean(r.emailed?.push), emailReason: r.emailed?.reason || "" };
}

export async function read(origin, id) {
    await findThread(origin, id);
    const t = await run(() => C.teamRead(origin, id));
    return { id: String(t._id), unread: 0, teamReadAt: t.teamReadAt };
}

export async function setStatus(origin, id, status) {
    if (!C.STATUSES.includes(status)) throw new AdminError("invalid_value", `status is one of ${C.STATUSES.join(", ")}`);
    const t = await findThread(origin, id);
    if (t.status === status) return { before: { status }, after: { status } };
    await ChatThread.updateOne({ _id: t._id, origin }, { $set: { status } });
    return { before: { status: t.status }, after: { status } };
}

export async function update(origin, id, { assignedTo, topic } = {}) {
    const t = await findThread(origin, id);
    const set = {};
    if (assignedTo !== undefined) set.assignedTo = String(assignedTo || "").trim().toLowerCase().slice(0, 120);
    if (topic !== undefined) {
        if (topic && !C.TOPICS.includes(String(topic))) throw new AdminError("invalid_value", `topic is one of ${C.TOPICS.join(", ")}`);
        set.topic = String(topic || "");
    }
    if (!Object.keys(set).length) throw new AdminError("invalid_value", "Nothing to change");
    const next = await ChatThread.findOneAndUpdate({ _id: t._id, origin }, { $set: set }, { new: true }).lean();
    return { id: String(next._id), assignedTo: next.assignedTo || "", topic: next.topic || "" };
}

/** Unread and late counts for the console's menu badge. */
export async function summary(origin) {
    const [unread, open, late] = await Promise.all([
        ChatThread.countDocuments({ origin, teamUnread: { $gt: 0 } }),
        ChatThread.countDocuments({ origin, status: "open", messages: { $gt: 0 } }),
        ChatThread.countDocuments({ origin, status: "open", lastFrom: "member", lastAt: { $lt: new Date(Date.now() - LATE_HOURS * 36e5) } }),
    ]);
    return { unread, open, late, lateHours: LATE_HOURS };
}

// ---- change feed: chat messages and conversations changed since a cursor (same paging as /api/v1/changes/*) ----

export const toChatMessage = (m) => ({
    id: String(m._id), thread: String(m.thread), member: String(m.user), from: m.from, text: m.text,
    agent: m.from === "team" ? m.agent?.name || "" : null, readAt: m.readAt || null, createdAt: m.createdAt, updatedAt: m.updatedAt,
});
export const toChatThread = (t) => ({
    id: String(t._id), member: String(t.user), status: t.status, topic: t.topic || "", segment: t.segment, assignedTo: t.assignedTo || "",
    messages: t.messages || 0, unread: t.teamUnread || 0, memberUnread: t.memberUnread || 0, lastAt: t.lastAt, lastFrom: t.lastFrom, updatedAt: t.updatedAt,
});

/** kind: messages (default) or threads. Answers { items, cursor, more }. */
export async function changes(origin, { kind = "messages", cursor, since, limit } = {}) {
    const n = clampLimit(limit, "chat");
    let filter;
    try {
        filter = pageFilter({ origin, cursor, since, toId: oid });
    } catch (e) {
        throw new AdminError("invalid_value", e.message);
    }
    if (kind === "threads") return pageOf(await ChatThread.find(filter).sort(PAGE_SORT).limit(n + 1).lean(), n, cursor, toChatThread);
    if (kind !== "messages") throw new AdminError("invalid_value", "kind is messages or threads");
    return pageOf(await ChatMessage.find(filter).sort(PAGE_SORT).limit(n + 1).lean(), n, cursor, toChatMessage);
}
