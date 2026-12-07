// Member chat with the panel team (Messages page, Dec 2026).
//
// The member writes from /member/messages (routes/api/Chat.js, /api/v1/chat). The team reads and answers from MADP's
// console over the signed panel admin API (admin/chat.js, /api/v1/admin/chat, capability admin.chat), one brand at a
// time. Each member has one conversation per brand (ChatThread) with its messages (ChatMessage). Nothing here e-mails
// anyone unless the brand's email_chat_reply switch is on (off by default): then a member who kept e-mails on gets one
// "you have a reply" e-mail per conversation at most every EMAIL_GAP_MS. Teens are never e-mailed from here.
//
// Status: open (the member wrote last, the team owes a reply), waiting (the team answered), closed (the team closed
// it; a new member message opens it again).
import mongoose from "mongoose";
import { ChatThread, ChatMessage, User, MemberPreference } from "../model/index.js";
import { memberType } from "../engagement/http.js";
import { isOn } from "../engagement/switches.js";
import { fsLogger } from "../utils/index.js";

export const MAX_TEXT = 2000;
export const PAGE = 40;
export const TOPICS = ["surveys", "points", "rewards", "profile", "account", "other"];
export const STATUSES = ["open", "waiting", "closed"];
export const EMAIL_SWITCH = "email_chat_reply";
const EMAIL_GAP_MS = 6 * 60 * 60 * 1000;

export class ChatError extends Error {
    constructor(code, message, status = 400) {
        super(message || code);
        this.code = code;
        this.status = status;
    }
}

const oid = (v) => new mongoose.Types.ObjectId(String(v));
export const isId = (v) => /^[a-f0-9]{24}$/i.test(String(v || ""));
// plain text only: no tags, no control characters, line breaks kept (at most two in a row)
export function cleanText(v) {
    const s = String(v ?? "")
        .replace(/<[^>]*>/g, "")
        // eslint-disable-next-line no-control-regex
        .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "")
        .replace(/\r\n?/g, "\n")
        .replace(/\n{3,}/g, "\n\n")
        .trim();
    if (!s) throw new ChatError("invalid_value", "Write a message first");
    if (s.length > MAX_TEXT) throw new ChatError("invalid_value", `A message is at most ${MAX_TEXT} characters`);
    return s;
}
const cleanClientId = (v) => (typeof v === "string" && /^[A-Za-z0-9_-]{6,64}$/.test(v) ? v : null);
const preview = (s) => String(s || "").replace(/\s+/g, " ").trim().slice(0, 140);

export const messageView = (m) => ({
    id: String(m._id),
    from: m.from,
    text: m.text,
    agent: m.from === "team" ? (m.agent?.name || "MFR team") : null,
    at: m.createdAt,
    readAt: m.readAt || null,
    clientId: m.clientId || null,
});

export const threadView = (t) => (t ? {
    id: String(t._id),
    status: t.status,
    topic: t.topic || "",
    messages: t.messages || 0,
    lastAt: t.lastAt || null,
    lastFrom: t.lastFrom || "",
    memberUnread: t.memberUnread || 0,
    teamReadAt: t.teamReadAt || null,
} : null);

/** Messages of one conversation, newest page first, returned oldest to newest. `before` is a message id. */
export async function page(thread, before, limit = PAGE) {
    const q = { thread: thread._id, origin: thread.origin, isDeleted: { $ne: true } };
    if (before) {
        if (!isId(before)) throw new ChatError("invalid_value", "before is a message id");
        const ref = await ChatMessage.findOne({ _id: oid(before), thread: thread._id }).select("createdAt").lean();
        if (ref) q.$or = [{ createdAt: { $lt: ref.createdAt } }, { createdAt: ref.createdAt, _id: { $lt: ref._id } }];
    }
    const rows = await ChatMessage.find(q).sort({ createdAt: -1, _id: -1 }).limit(limit + 1).lean();
    const more = rows.length > limit;
    return { items: rows.slice(0, limit).reverse().map(messageView), more };
}

async function threadOf(userId, origin, create = false, user = null) {
    const t = await ChatThread.findOne({ origin, user: oid(userId) }).lean();
    if (t || !create) return t;
    const u = user || await User.findOne({ _id: oid(userId), origin }).select("category").lean();
    try {
        return (await ChatThread.create({ origin, user: oid(userId), segment: memberType(u), status: "open" })).toObject();
    } catch (e) {
        if (e?.code === 11000) return ChatThread.findOne({ origin, user: oid(userId) }).lean(); // two first messages at once
        throw e;
    }
}

// ---- member side (/api/v1/chat) ----

/** The member's conversation and its latest messages (or an empty one: nothing is stored until they write). */
export async function mine(userId, origin, { before } = {}) {
    const t = await threadOf(userId, origin);
    if (!t) return { thread: null, items: [], more: false, topics: TOPICS, maxLength: MAX_TEXT };
    return { thread: threadView(t), ...(await page(t, before)), topics: TOPICS, maxLength: MAX_TEXT };
}

export async function unread(userId, origin) {
    const t = await ChatThread.findOne({ origin, user: oid(userId) }).select("memberUnread").lean();
    return { n: t?.memberUnread || 0 };
}

/** A message from the member. Opens the conversation (again) and tells the team. */
export async function memberSend(user, origin, { text, topic, clientId } = {}) {
    const body = cleanText(text);
    const cid = cleanClientId(clientId);
    const t = await threadOf(user._id, origin, true, user);
    if (cid) {
        const dup = await ChatMessage.findOne({ thread: t._id, clientId: cid }).lean();
        if (dup) return { message: messageView(dup), thread: threadView(t) };
    }
    let m;
    try {
        m = await ChatMessage.create({ origin, thread: t._id, user: t.user, from: "member", text: body, clientId: cid });
    } catch (e) {
        if (e?.code === 11000 && cid) return { message: messageView(await ChatMessage.findOne({ thread: t._id, clientId: cid }).lean()), thread: threadView(t) };
        throw e;
    }
    const set = { status: "open", lastAt: m.createdAt, lastFrom: "member", lastText: preview(body), segment: memberType(user) };
    if (topic && TOPICS.includes(String(topic)) && !t.topic) set.topic = String(topic);
    const next = await ChatThread.findOneAndUpdate({ _id: t._id }, { $set: set, $inc: { messages: 1, teamUnread: 1 } }, { new: true }).lean();
    return { message: messageView(m.toObject()), thread: threadView(next) };
}

/** The member has seen the team's messages. */
export async function memberRead(userId, origin) {
    const t = await threadOf(userId, origin);
    if (!t) return { thread: null };
    const now = new Date();
    await ChatMessage.updateMany({ thread: t._id, from: "team", readAt: null }, { $set: { readAt: now } });
    const next = await ChatThread.findOneAndUpdate({ _id: t._id }, { $set: { memberUnread: 0, memberReadAt: now } }, { new: true }).lean();
    return { thread: threadView(next) };
}

// ---- team side (admin/chat.js, signed by MADP) ----

/** A team message to the member. Starts the conversation when the member has none yet. */
export async function teamSend(origin, userId, { text, agentName, clientId, close = false } = {}, actor = "") {
    const body = cleanText(text);
    const cid = cleanClientId(clientId);
    const u = await User.findOne({ _id: oid(userId), origin, isDeleted: { $ne: true } }).select("category mail name address isActive").lean();
    if (!u) throw new ChatError("not_found", "Member not found", 404);
    const t = await threadOf(userId, origin, true, u);
    if (cid) {
        const dup = await ChatMessage.findOne({ thread: t._id, clientId: cid }).lean();
        if (dup) return { message: messageView(dup), thread: t, member: u, duplicate: true };
    }
    const m = await ChatMessage.create({
        origin, thread: t._id, user: t.user, from: "team", text: body, clientId: cid,
        agent: { name: String(agentName || "MFR team").trim().slice(0, 60) || "MFR team", actor: String(actor || "").slice(0, 80) },
    });
    // answering clears what the team had not read yet: they have it open
    const next = await ChatThread.findOneAndUpdate(
        { _id: t._id },
        { $set: { status: close ? "closed" : "waiting", lastAt: m.createdAt, lastFrom: "team", lastText: preview(body), teamUnread: 0, teamReadAt: m.createdAt }, $inc: { messages: 1, memberUnread: 1 } },
        { new: true },
    ).lean();
    await ChatMessage.updateMany({ thread: t._id, from: "member", readAt: null }, { $set: { readAt: m.createdAt } });
    const emailed = await notify(origin, u, next);
    return { message: messageView(m.toObject()), thread: next, member: u, emailed };
}

export async function teamRead(origin, threadId) {
    const t = await ChatThread.findOne({ _id: oid(threadId), origin }).lean();
    if (!t) throw new ChatError("not_found", "Conversation not found", 404);
    const now = new Date();
    await ChatMessage.updateMany({ thread: t._id, from: "member", readAt: null }, { $set: { readAt: now } });
    return ChatThread.findOneAndUpdate({ _id: t._id }, { $set: { teamUnread: 0, teamReadAt: now } }, { new: true }).lean();
}

// ---- notifications (switched off by default) ----

/**
 * After a team reply: a browser push when the brand's push switch is on and the member allowed it, and one e-mail per
 * EMAIL_GAP_MS when email_chat_reply is on. Never for teens, never to members who switched e-mails off.
 * Answers what was sent: { email: bool, push: bool, reason }.
 */
async function notify(origin, u, t) {
    const out = { email: false, push: false, reason: "" };
    try {
        if (await isOn(origin, "push")) {
            const { pushTo } = await import("../engagement/account.js");
            await pushTo(u._id, origin, { title: "New reply from the MyFrequentRewards team", body: t.lastText, url: "/member/messages" });
            out.push = true;
        }
    } catch (e) { fsLogger.Log("chat push failed", { error: e.message }); }
    if (!(await isOn(origin, EMAIL_SWITCH))) { out.reason = "switch_off"; return out; }
    if (memberType(u) === "teen") { out.reason = "teen"; return out; }
    if (!u.mail || u.isActive === false) { out.reason = "no_email"; return out; }
    const prefs = await MemberPreference.findOne({ user: u._id, origin }).lean();
    if (prefs?.notifications?.email === false) { out.reason = "member_opted_out"; return out; }
    if (t.emailedAt && Date.now() - new Date(t.emailedAt).getTime() < EMAIL_GAP_MS) { out.reason = "recently_emailed"; return out; }
    // claim the slot first, so two replies at once send one e-mail
    const claimed = await ChatThread.updateOne(
        { _id: t._id, $or: [{ emailedAt: null }, { emailedAt: { $lt: new Date(Date.now() - EMAIL_GAP_MS) } }] },
        { $set: { emailedAt: new Date() } },
    );
    if (!claimed.modifiedCount) { out.reason = "recently_emailed"; return out; }
    const { send, siteUrl } = await import("../engagement/mail.js");
    const { brandName } = await import("../engagement/transactional.js");
    out.email = await send({
        origin, to: u.mail, template: "chat-reply", subject: `${brandName(origin)}: you have a new reply`,
        data: { member: { firstName: u.name?.first || "there" }, reply: { text: t.lastText }, links: { messages: `${siteUrl(origin)}/member/messages` } },
    });
    if (!out.email) out.reason = "send_failed";
    return out;
}
