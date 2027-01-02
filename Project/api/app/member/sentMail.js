// What the e-mails of this panel looked like, so the team can open "the mail this member got" in MADP (Kunal, 2 Jan 2027).
// utils/sendMail.js hands every mail over after it went out. Links, codes and anything that opens an account are taken out
// before saving, so nobody can use a saved mail in the member's name. The address is kept only as a hash. The list stays;
// the content goes by itself after KEEP_DAYS. Same file in all three panels.
import crypto from "node:crypto";
import { promisify } from "node:util";
import zlib from "node:zlib";
import { SentMail, SentMailBody, User } from "../model/index.js";
import { AdminError } from "../admin/http.js";
import { maskEmail } from "../admin/mask.js";
import { parentOf } from "./connectPanel.js";

export const PAGE = 25;
const MAX_BYTES = 400_000; // a mail far bigger than any of ours is listed without its content
const gzip = promisify(zlib.gzip), gunzip = promisify(zlib.gunzip);
const isId = (v) => /^[a-f0-9]{24}$/i.test(String(v));
/** One panel can be reached with and without www; its mails are one list. */
const site = (origin) => String(origin || "").replace(/^https?:\/\//i, "").replace(/^www\./i, "").replace(/[/:].*$/, "").toLowerCase();
const clean = (mail) => String(mail || "").trim().toLowerCase();
const keyOf = (origin, mail) => crypto.createHash("sha256").update(`${site(origin)}|${clean(mail)}`).digest("hex");

const HIDDEN = "[hidden]";
/** The mail as it looked, without what it could do: no links, scripts, forms, tracking pictures, codes or long tokens. */
export function hideSecrets(html) {
    return String(html)
        .replace(/<(script|noscript|iframe|object|form)\b[\s\S]*?<\/\1\s*>/gi, "")
        .replace(/<!--[\s\S]*?-->/g, (c) => (/\[if|endif/i.test(c) ? c.replace(/\bhttps?:\/\/[^\s"'<>]+/gi, "#") : ""))
        .replace(/<(?:img)\b[^>]*\b(?:width|height)\s*=\s*["']?[01](?:px)?["'\s/>][^>]*>/gi, "")
        .replace(/\s(href|action|formaction|ping|on[a-z]+)\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, (m, a) => (a.toLowerCase() === "href" ? ' href="#"' : ""))
        .replace(/(\bsrc\s*=\s*["'])([^"'?]+)\?[^"']*/gi, "$1$2")
        .replace(/>([^<]+)</g, (m, text) => `>${hideText(text)}<`);
}
/** The same for the words between the tags. */
function hideText(text) {
    return text
        .replace(/\bhttps?:\/\/[^\s"'<>]+/gi, (u) => (/[?#]/.test(u) || /[\w-]{16,}/.test(u.replace(/^https?:\/\/[^/]+/, "")) ? HIDDEN : u))
        .replace(/\b(?=[\w-]*\d)(?=[\w-]*[a-z])[\w-]{20,}\b/gi, HIDDEN)
        .replace(/\b(code|otp|pin|password|passcode)\b([^<]{0,40}?)\b([A-Z0-9]{4,10})\b/g, (m, w, gap, v) => (/\d/.test(v) ? `${w}${gap}${HIDDEN}` : m))
        .replace(/^(\s*)\d{4,8}(\s*)$/, `$1${HIDDEN}$2`);
}

const went = (r) => r?.status >= 200 && r.status < 300 && r.data?.status !== "error" && !r.data?.error;

/** Called by utils/sendMail.js after the mail went out. Never throws, and nobody waits for it. */
export async function keep(origin, to, subject, content, answer) {
    try {
        const home = site(origin);
        const list = (Array.isArray(to) ? to : String(to || "").split(",")).map(clean).filter((m) => m.includes("@") && m.split("@")[1] !== home).slice(0, 5);
        if (!home || !list.length) return;
        const html = typeof content === "string" ? hideSecrets(content) : "";
        const at = new Date();
        const body = html && Buffer.byteLength(html) <= MAX_BYTES ? await gzip(html) : null;
        for (const mail of list) {
            const row = await SentMail.create({ origin: home, to: keyOf(origin, mail), subject: hideText(String(subject || "")).slice(0, 300), ok: went(answer), at });
            if (body) await SentMailBody.create({ _id: row._id, origin: home, gz: body, at });
        }
    } catch (e) {
        console.error("sent mail not kept:", e.message);
    }
}

/** The hash of the member's address, or of the parent's with who=parent. */
async function keyFor(origin, id, who) {
    const u = isId(id) ? await User.findOne({ _id: id, origin, isDeleted: { $ne: true } }).select("mail").lean() : null;
    if (!u) throw new AdminError("not_found", "Member not found", 404);
    const mail = who === "parent" ? (await parentOf({ origin, user: { _id: u._id } }))?.email : u.mail;
    return mail ? { key: keyOf(origin, mail), masked: maskEmail(mail) } : null;
}

/** GET /members/:id/mails: what this member (or, with who=parent, the teen's parent) got from the panel itself, newest first. */
export async function list(origin, id, { who, page } = {}) {
    const k = await keyFor(origin, id, who);
    const p = Math.min(Math.max(Number.parseInt(page, 10) || 1, 1), 1000);
    if (!k) return { items: [], total: 0, page: p, pageSize: PAGE, to: null };
    const where = { origin: site(origin), to: k.key };
    const [rows, total] = await Promise.all([SentMail.find(where).sort({ at: -1 }).skip((p - 1) * PAGE).limit(PAGE).lean(), SentMail.countDocuments(where)]);
    return { items: rows.map((r) => ({ id: String(r._id), subject: r.subject, ok: r.ok, at: r.at })), total, page: p, pageSize: PAGE, to: k.masked };
}

/** GET /members/:id/mails/:mailId: one of them. `html` is null once the content is gone. */
export async function open(origin, id, mailId, { who } = {}) {
    const k = await keyFor(origin, id, who);
    const row = k && isId(mailId) ? await SentMail.findOne({ _id: mailId, origin: site(origin), to: k.key }).lean() : null;
    if (!row) throw new AdminError("not_found", "Mail not found", 404);
    const body = await SentMailBody.findById(row._id).lean();
    const gz = body?.gz?.buffer ?? body?.gz;
    return { id: String(row._id), subject: row.subject, ok: row.ok, at: row.at, to: k.masked, html: gz ? (await gunzip(gz)).toString("utf8") : null };
}

/** Deleting an account for good also deletes its mails. */
export async function forget(origin, mail) {
    if (!mail) return;
    const where = { origin: site(origin), to: keyOf(origin, mail) };
    const ids = (await SentMail.find(where).select("_id").lean()).map((r) => r._id);
    await SentMailBody.deleteMany({ _id: { $in: ids } });
    await SentMail.deleteMany({ _id: { $in: ids } });
}
