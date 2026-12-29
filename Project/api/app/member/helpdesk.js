// Help and Raise a ticket, answered by MADP's automated support (docs/SUPPORT_AUTOMATION.md in kunalsharma-ai/MADP).
// The member's browser only talks to this backend (/api/v1/helpdesk). This backend adds the signed-in member's id,
// e-mail and first name and calls MADP's Ticket API (/api/v1/support/intake/...) server to server, signed with the
// panel's ticket key: x-madp-origin is the panel code, x-madp-actor is "panel", and x-madp-signature is the hex
// HMAC-SHA256 over the Panel API Contract's canonical string.
// Where MADP is, the panel code and the key come from MADP itself: MADP sends them over the panel token it already
// uses (admin.support.link, contract 1.8.0, admin/supportLink.js, kept in SupportLink per brand). Nothing has to be
// set on this server. Older set-ups that put these in the server's environment keep working until MADP links:
//   MADP_SUPPORT_URL    MADP's address, e.g. https://madp.example.com (no path)
//   MADP_SUPPORT_KEY    the panel ticket key from MADP Support settings
//   MADP_SUPPORT_PANEL  this panel's code in MADP (default below)
// With neither, the help desk is off and the member's Support page keeps the panel's own tickets.
import crypto from "node:crypto";
import mongoose from "mongoose";
import { SupportLink, User, Response, Redemption, PartnerSurvey } from "../model/index.js";
import { helpdeskTicketCreated } from "./ticketMail.js";

export const DEFAULT_PANEL = "mfr";
const INTAKE = "/api/v1/support/intake";
const TIMEOUT_MS = 10_000;
const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];
const IMAGE_MAX = 2 * 1024 * 1024;

export class HelpdeskError extends Error {
    constructor(status, code, message, fields) {
        super(message);
        this.status = status;
        this.code = code;
        this.fields = fields;
    }
}

export function config(env = process.env) {
    const url = String(env.MADP_SUPPORT_URL || "").trim().replace(/\/+$/, "");
    const key = String(env.MADP_SUPPORT_KEY || "").trim();
    const panel = String(env.MADP_SUPPORT_PANEL || DEFAULT_PANEL).trim().toLowerCase();
    return { url, key, panel, enabled: Boolean(url && key && /^https?:\/\//.test(url)) };
}

// The link MADP set, per brand, read again after LINK_TTL_MS (a new link on this replica is used at once).
const LINK_TTL_MS = 30_000;
const links = new Map();

/** Drop the remembered link of one brand (or all), so the next call reads it again. */
export function forget(origin) {
    if (origin === undefined) links.clear();
    else links.delete(origin);
}

/** The help desk settings for one brand: the link MADP set over the panel token, else the environment values. */
export async function configFor(origin, env = process.env) {
    // No brand, or no database right now: the environment values (the old way), never a guess.
    if (!origin || mongoose.connection.readyState !== 1) return { ...config(env), source: "env" };
    let hit = links.get(origin);
    if (!hit || Date.now() - hit.at > LINK_TTL_MS) {
        hit = { at: Date.now(), doc: await SupportLink.findOne({ origin }).select("+key").lean() };
        links.set(origin, hit);
    }
    const d = hit.doc;
    if (d?.madpUrl && d.key && d.panelCode) return { url: String(d.madpUrl).replace(/\/+$/, ""), key: d.key, panel: d.panelCode, enabled: true, source: "madp" };
    return { ...config(env), source: "env" };
}

/** The canonical string of the Panel API Contract (signing.ts in @madp/panel-contract). */
export function canonical({ timestamp, nonce, method, path, origin, actor, body }) {
    const bodyHash = crypto.createHash("sha256").update(body || "").digest("hex");
    return `${timestamp}\n${nonce}\n${method.toUpperCase()}\n${path}\n${origin}\n${actor}\n${bodyHash}`;
}

export function signedHeaders(secret, { method, path, origin, actor, body, now = Date.now(), nonce = crypto.randomBytes(16).toString("hex") }) {
    const timestamp = String(Math.floor(now / 1000));
    const signature = crypto.createHmac("sha256", secret).update(canonical({ timestamp, nonce, method, path, origin, actor, body })).digest("hex");
    return { "x-madp-timestamp": timestamp, "x-madp-nonce": nonce, "x-madp-origin": origin, "x-madp-actor": actor, "x-madp-signature": signature };
}

const qs = (query = {}) => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries(query)) if (v !== undefined && v !== null && v !== "") p.set(k, String(v));
    const s = p.toString();
    return s ? `?${s}` : "";
};

/** One signed call to MADP. Answers { status, data, raw } or throws HelpdeskError. */
export async function madp(method, path, { query, body, idempotencyKey, raw = false } = {}, cfg = config()) {
    if (!cfg.enabled) throw new HelpdeskError(503, "not_configured", "The help desk is not switched on yet");
    const signedPath = `${INTAKE}${path}${qs(query)}`;
    const text = body === undefined ? "" : JSON.stringify(body);
    const headers = {
        accept: raw ? "*/*" : "application/json",
        ...(body === undefined ? {} : { "content-type": "application/json" }),
        ...(idempotencyKey ? { "idempotency-key": idempotencyKey } : {}),
        ...signedHeaders(cfg.key, { method, path: signedPath, origin: cfg.panel, actor: "panel", body: text }),
    };
    let res;
    try {
        res = await fetch(`${cfg.url}${signedPath}`, { method, headers, body: body === undefined ? undefined : text, redirect: "manual", signal: AbortSignal.timeout(TIMEOUT_MS) });
    } catch {
        throw new HelpdeskError(503, "unreachable", "Our help desk is not reachable right now. Please try again in a few minutes.");
    }
    if (raw && res.ok) return { status: res.status, raw: Buffer.from(await res.arrayBuffer()), type: res.headers.get("content-type") || "application/octet-stream" };
    const json = await res.json().catch(() => null);
    if (!res.ok) {
        // A signature problem is ours to fix, not the member's: say so without the details.
        if (res.status === 401) throw new HelpdeskError(503, "not_connected", "Our help desk is being set up. Please try again later.");
        if (res.status === 409 && json?.error === "UNAUTHORIZED") throw new HelpdeskError(503, "retry", "Please try again.");
        throw new HelpdeskError(res.status >= 500 ? 503 : res.status, String(json?.error || "error").toLowerCase(), String(json?.message || "Something went wrong").slice(0, 300), json?.fields);
    }
    return { status: res.status, data: json };
}

// ---- the signed-in member -------------------------------------------------------------------------------------

const memberIdOf = (req) => {
    if (!req.user || req.user.isApp || !mongoose.isValidObjectId(String(req.user._id || ""))) throw new HelpdeskError(403, "forbidden", "Members only");
    return String(req.user._id);
};

async function member(req) {
    const id = memberIdOf(req);
    const u = await User.collection.findOne({ _id: new mongoose.Types.ObjectId(id), origin: req.origin, isDeleted: { $ne: true } });
    if (!u) throw new HelpdeskError(403, "forbidden", "Members only");
    return u;
}

const lang = (v) => (String(v || "").toLowerCase() === "hi" ? "hi" : "en");
const TICKET_NO = /^[A-Z0-9-]{4,24}$/;
const ticketNo = (v) => {
    const s = String(v || "").toUpperCase();
    if (!TICKET_NO.test(s)) throw new HelpdeskError(404, "not_found", "No such ticket");
    return encodeURIComponent(s);
};
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const uuid = (v) => {
    if (!UUID.test(String(v || ""))) throw new HelpdeskError(404, "not_found", "Not found");
    return String(v).toLowerCase();
};
const text = (v, n) => (v == null ? null : String(v).trim().slice(0, n) || null);

/** A screenshot from the form: { name, type, data (base64) }, JPG/PNG/WebP up to 2 MB. */
export function attachment(a) {
    if (!a) return null;
    const type = String(a.type || "").toLowerCase();
    if (!IMAGE_TYPES.includes(type)) throw new HelpdeskError(422, "validation", "The screenshot must be a JPG, PNG or WebP image", ["attachment"]);
    const data = String(a.data || "").replace(/^data:[^;]+;base64,/, "");
    if (!/^[A-Za-z0-9+/]+={0,2}$/.test(data) || Buffer.byteLength(data, "base64") > IMAGE_MAX)
        throw new HelpdeskError(422, "validation", "The screenshot must be an image of 2 MB or less", ["attachment"]);
    return { name: String(a.name || "screenshot").replace(/[^\w.\- ]+/g, "_").slice(0, 120) || "screenshot", type, data };
}

export const status = async (req) => {
    const c = await configFor(req?.origin);
    return { enabled: c.enabled };
};

/** A call to MADP with this brand's settings. */
const ask = async (req, method, path, opts = {}) => madp(method, path, opts, await configFor(req.origin));

export async function topics(req) {
    memberIdOf(req);
    return (await ask(req, "GET", "/topics", { query: { language: lang(req.query.language) } })).data;
}

export async function faq(req) {
    memberIdOf(req);
    const topic = text(req.query.topic, 20);
    return (await ask(req, "GET", "/faq", { query: { q: text(req.query.q, 200) || "", language: lang(req.query.language), topic } })).data;
}

export async function faqView(req) {
    memberIdOf(req);
    return (await ask(req, "POST", `/faq/${uuid(req.params.id)}/view`, { body: {} })).data;
}

export async function faqFeedback(req) {
    memberIdOf(req);
    return (await ask(req, "POST", `/faq/${uuid(req.params.id)}/feedback`, { body: { helpful: req.body?.helpful === true } })).data;
}

/**
 * The member's recent surveys and reward requests for the form's pickers. Surveys include the partner survey cards
 * MADP put on their Surveys page; a card's ref is MADP's card key, so a question about it reaches Supply360.
 */
export async function pickers(req) {
    const id = new mongoose.Types.ObjectId(memberIdOf(req));
    const since = new Date(Date.now() - 120 * 86_400_000);
    const [rows, reds, cards] = await Promise.all([
        Response.collection.find({ user: id, origin: req.origin, isDeleted: { $ne: true }, updatedAt: { $gte: since } }).sort({ updatedAt: -1 }).limit(20).toArray(),
        Redemption.collection.find({ user: id, origin: req.origin, createdAt: { $gte: since } }).sort({ createdAt: -1 }).limit(20).toArray(),
        PartnerSurvey.collection.find({ user: id, origin: req.origin, updatedAt: { $gte: since } }).sort({ updatedAt: -1 }).limit(20).toArray(),
    ]);
    return {
        surveys: [
            ...cards.map((c) => ({ ref: String(c.key).slice(0, 40), label: String(c.name || "Survey").slice(0, 120), status: c.status || "", at: c.updatedAt || null, partner: true })),
            ...rows.filter((r) => r.survey?.slug).map((r) => ({ ref: String(r.survey.slug).slice(0, 40), label: String(r.survey.name || r.survey.slug).slice(0, 120), status: r.status || "", at: r.updatedAt || null })),
        ]
            .sort((a, b) => new Date(b.at || 0) - new Date(a.at || 0))
            .slice(0, 30),
        redemptions: reds.map((r) => ({ ref: String(r.reference).slice(0, 40), label: `${String(r.item?.title || "Reward").slice(0, 100)} (${r.points} points)`, status: r.status || "", at: r.createdAt || null })),
    };
}

export async function createTicket(req) {
    const u = await member(req);
    const b = req.body || {};
    const category = text(b.category, 40);
    if (!category) throw new HelpdeskError(422, "validation", "Please choose a topic", ["category"]);
    if (!u.mail) throw new HelpdeskError(422, "validation", "Your account has no e-mail address", ["member_email"]);
    const key = /^[A-Za-z0-9._:-]{8,120}$/.test(String(req.headers["idempotency-key"] || "")) ? String(req.headers["idempotency-key"]) : crypto.randomUUID();
    const body = {
        member_id: String(u._id),
        member_email: String(u.mail).toLowerCase(),
        member_first_name: text(u.name?.first, 80),
        language: lang(b.language),
        category,
        sub_category: text(b.sub_category, 60),
        survey_ref: text(b.survey_ref, 40),
        redemption_ref: text(b.redemption_ref, 40),
        message: text(b.message, 1000),
        attachment: attachment(b.attachment),
        ...(b.website ? { website: String(b.website).slice(0, 200) } : {}),
    };
    const created = (await ask(req, "POST", "/tickets", { body, idempotencyKey: key })).data;
    // issue #238: MADP sends no "we have your request" mail (only its answers, once its own sending is on), so the
    // panel sends the member the same received mail as its own tickets. Never fails the ticket.
    await helpdeskTicketCreated(req.origin, u, created, { category, subCategory: body.sub_category });
    return created;
}

export async function listTickets(req) {
    const id = memberIdOf(req);
    return (await ask(req, "GET", `/members/${encodeURIComponent(id)}/tickets`)).data;
}

export async function unread(req) {
    const id = memberIdOf(req);
    return (await ask(req, "GET", `/members/${encodeURIComponent(id)}/unread`)).data;
}

export async function thread(req) {
    const id = memberIdOf(req);
    return (await ask(req, "GET", `/tickets/${ticketNo(req.params.no)}`, { query: { member_id: id } })).data;
}

export async function reply(req) {
    const id = memberIdOf(req);
    const message = text(req.body?.message, 1000);
    if (!message) throw new HelpdeskError(422, "validation", "Please write a message", ["message"]);
    return (await ask(req, "POST", `/tickets/${ticketNo(req.params.no)}/messages`, { body: { member_id: id, message, attachment: attachment(req.body?.attachment) } })).data;
}

export async function feedback(req) {
    const id = memberIdOf(req);
    if (typeof req.body?.solved !== "boolean") throw new HelpdeskError(422, "validation", "solved is yes or no", ["solved"]);
    return (await ask(req, "POST", `/tickets/${ticketNo(req.params.no)}/feedback`, { body: { member_id: id, solved: req.body.solved } })).data;
}

export async function clarify(req) {
    const id = memberIdOf(req);
    const b = req.body || {};
    const body = { member_id: id, intent_code: String(b.intent_code || "").slice(0, 10) };
    if (["points", "rewards", "survey", "account", "other"].includes(b.about)) body.about = b.about;
    if (typeof b.recent === "boolean") body.recent = b.recent;
    return (await ask(req, "POST", `/tickets/${ticketNo(req.params.no)}/clarify`, { body })).data;
}

export async function screenshot(req) {
    const id = memberIdOf(req);
    return ask(req, "GET", `/tickets/${ticketNo(req.params.no)}/attachments/${uuid(req.params.id)}`, { query: { member_id: id }, raw: true });
}
