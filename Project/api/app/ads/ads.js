// Ad manager: campaigns, ad spaces, serving, counting and reports. Used by
//   • the MADP console (signed admin API, /api/v1/admin/ads/*, see admin/routes.js)
//   • the member portal's admin "Ads" page (signed-in admins, /api/v1/ads/admin/*, see routes/api/Ads.js)
//   • the website and member area (GET /api/v1/ads/serve, POST /api/v1/ads/event — public, no personal data)
//
// Safety rules kept here (not in the browser):
//   • text is plain text, tags are stripped; links must be https; images/videos are https or files uploaded here
//   • a campaign goes live only after a SECOND admin approves it (four eyes); editing a live ad sends it back for approval
//   • teen slots, and every slot a teen member sees, only ever get Frequent Research products marked teen-safe
//   • ads switch on per brand with the `ads_site` / `ads_member` feature switches (off by default)
//   • counting stores numbers per day, ad, slot, page and device; "unique views" keep only a salted one-way hash of a
//     random browser id that the website sends after analytics consent
import crypto from "node:crypto";
import mongoose from "mongoose";
import { AdCampaign, AdSlotSetting, AdStat, AdUnique } from "../model/index.js";
import { AdminError } from "../admin/http.js";
import * as Switches from "../engagement/switches.js";
import { FORMATS, NO_AD_ZONES, SLOTS, SLOT_BY_ID } from "./slots.js";

export const STATUSES = ["draft", "pending", "scheduled", "active", "paused", "expired", "rejected"];
const KINDS = ["sponsor", "house"];
const ARTS = ["orbit", "stack", "wave", "grid", "pulse"];
const DEVICES = ["desktop", "tablet", "mobile"];
const EVENT_TYPES = { impression: "impressions", click: "clicks", close: "closes", video_play: "plays", video_end: "videoEnds", expand: "expands" };
const CREATIVE_FIELDS = ["advertiser", "kind", "title", "body", "cta", "url", "image", "video", "videoSecs", "mark", "icon", "art", "c1", "c2", "points", "teenSafe"];

// ── validation ───────────────────────────────────────────────────────────────────────────────────────────────────
const bad = (msg, code = "invalid_value") => new AdminError(code, msg);
function text(v, name, max, { required = false } = {}) {
    if (v == null || v === "") { if (required) throw bad(`${name} is required`); return ""; }
    if (typeof v !== "string") throw bad(`${name} is text`);
    // plain text only: no tags, no control characters
    const t = v.replace(/<[^>]*>/g, "").replace(/[<>]/g, "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
    if (required && !t) throw bad(`${name} is required`);
    if (t.length > max) throw bad(`${name} is at most ${max} characters`);
    return t;
}
export function httpsUrl(v, name = "url", { required = true } = {}) {
    if (v == null || v === "") { if (required) throw bad(`${name} is required`); return ""; }
    let u;
    try { u = new URL(String(v)); } catch { throw bad(`${name} must be a full https:// link`); }
    if (u.protocol !== "https:") throw bad(`${name} must start with https://`);
    if (u.username || u.password) throw bad(`${name} must not contain a user name or password`);
    if (String(v).length > 500) throw bad(`${name} is too long`);
    return u.toString();
}
function mediaUrl(v, name) {
    if (v == null || v === "") return "";
    const s = String(v);
    if (/^\/api\/v1\/ads\/media\/[a-f0-9]{32}\.(webp|png|jpe?g|mp4)$/.test(s)) return s; // uploaded here
    if (/^\/(images|ads)\/[\w\-/.]+\.(webp|png|jpe?g|svg|mp4)$/.test(s) && !s.includes("..")) return s; // site's own files
    return httpsUrl(s, name);
}
const color = (v, name, def) => {
    if (v == null || v === "") return def;
    if (!/^#[0-9a-f]{6}$/i.test(String(v))) throw bad(`${name} is a colour like #2F6BFF`);
    return String(v).toUpperCase();
};
const date = (v, name) => {
    if (v == null || v === "") return null;
    const d = new Date(v);
    if (Number.isNaN(d.getTime())) throw bad(`${name} is a date`);
    return d;
};
function placementsOf(list, kind, teenSafe) {
    if (!Array.isArray(list)) throw bad("placements is a list");
    if (list.length > SLOTS.length) throw bad("too many placements");
    const seen = new Set();
    return list.map((p) => {
        const slot = SLOT_BY_ID.get(String(p?.slot || ""));
        if (!slot) throw bad(`unknown ad space: ${p?.slot}`, "invalid_slot");
        if (seen.has(slot.id)) throw bad(`ad space listed twice: ${slot.id}`, "invalid_slot");
        seen.add(slot.id);
        if (slot.allow === "house" && kind !== "house") throw bad(`${slot.id} only takes Frequent Research products`, "invalid_slot");
        if (slot.teen && !teenSafe) throw bad(`${slot.id} is on a teen page: the ad must be marked teen-safe`, "invalid_slot");
        const devices = {};
        for (const d of DEVICES) devices[d] = p?.devices?.[d] !== false;
        if (!DEVICES.some((d) => devices[d])) throw bad(`${slot.id}: pick at least one device`);
        const priority = p?.priority == null ? 5 : Number(p.priority);
        if (!Number.isInteger(priority) || priority < 1 || priority > 10) throw bad("priority is 1 to 10");
        const perVisit = p?.perVisit == null ? 0 : Number(p.perVisit);
        if (!Number.isInteger(perVisit) || perVisit < 0 || perVisit > 20) throw bad("perVisit is 0 to 20");
        return { slot: slot.id, priority, devices, perVisit };
    });
}
export function clean(body = {}, current = null) {
    const has = (k) => Object.prototype.hasOwnProperty.call(body, k);
    const pick = (k) => (has(k) ? body[k] : current ? current[k] : undefined);
    const out = {};
    out.name = text(pick("name"), "name", 80, { required: true });
    out.advertiser = text(pick("advertiser"), "advertiser", 60, { required: true });
    out.kind = String(pick("kind") || "");
    if (!KINDS.includes(out.kind)) throw bad("kind is sponsor (paid advertiser) or house (Frequent Research product)");
    out.category = text(pick("category"), "category", 40) || "general";
    out.format = text(pick("format"), "format", 20) || "auto";
    if (out.format !== "auto" && !FORMATS[out.format]) throw bad("unknown format");
    out.title = text(pick("title"), "title", 90, { required: true });
    out.body = text(pick("body"), "description", 220);
    out.cta = text(pick("cta"), "button text", 24) || "Learn more";
    out.url = httpsUrl(pick("url"), "destination link");
    out.image = mediaUrl(pick("image"), "image");
    out.video = mediaUrl(pick("video"), "video");
    out.videoSecs = Math.max(0, Math.min(60, Math.round(Number(pick("videoSecs")) || 0)));
    out.mark = text(pick("mark"), "short mark", 4);
    out.icon = /^[a-zA-Z]{2,20}$/.test(String(pick("icon") || "")) ? String(pick("icon")) : "sparkle";
    out.art = ARTS.includes(pick("art")) ? pick("art") : "orbit";
    out.c1 = color(pick("c1"), "colour 1", "#2F6BFF");
    out.c2 = color(pick("c2"), "colour 2", "#14C9B5");
    const pts = pick("points") || [];
    if (!Array.isArray(pts) || pts.length > 3) throw bad("points is a list of up to 3 lines");
    out.points = pts.map((p, i) => text(p, `point ${i + 1}`, 80)).filter(Boolean);
    out.teenSafe = out.kind === "house" && Boolean(pick("teenSafe"));
    out.demo = Boolean(pick("demo"));
    out.startAt = date(pick("startAt"), "start date");
    out.endAt = date(pick("endAt"), "end date");
    if (out.startAt && out.endAt && out.endAt <= out.startAt) throw bad("the end date is after the start date");
    out.placements = placementsOf(pick("placements") || [], out.kind, out.teenSafe);
    return out;
}

// ── status ───────────────────────────────────────────────────────────────────────────────────────────────────────
// scheduled/active move with the clock: shown (and served) by their dates, whatever was stored
export function effectiveStatus(c, now = new Date()) {
    if (["scheduled", "active"].includes(c.status)) {
        if (c.endAt && now >= new Date(c.endAt)) return "expired";
        if (c.startAt && now < new Date(c.startAt)) return "scheduled";
        return "active";
    }
    if (c.status === "paused" && c.endAt && now >= new Date(c.endAt)) return "expired";
    return c.status;
}
const view = (c) => {
    const o = typeof c.toObject === "function" ? c.toObject() : c;
    return { ...o, id: String(o._id), status: effectiveStatus(o), storedStatus: o.status };
};
const oid = (id) => {
    if (!mongoose.isValidObjectId(id)) throw new AdminError("not_found", "No such ad", 404);
    return new mongoose.Types.ObjectId(String(id));
};
async function find(origin, id) {
    const c = await AdCampaign.findOne({ _id: oid(id), origin, isDeleted: { $ne: true } });
    if (!c) throw new AdminError("not_found", "No such ad", 404);
    return c;
}
const stepOf = (by, from, to, note) => ({ at: new Date(), by: String(by || "unknown"), from, to, note: note ? String(note).slice(0, 300) : undefined });

// ── campaigns ────────────────────────────────────────────────────────────────────────────────────────────────────
export async function list(origin, query = {}) {
    const q = { origin, isDeleted: { $ne: true } };
    if (query.kind && KINDS.includes(query.kind)) q.kind = query.kind;
    if (query.q) q.$or = [{ name: new RegExp(String(query.q).replace(/[^\w ]/g, ""), "i") }, { advertiser: new RegExp(String(query.q).replace(/[^\w ]/g, ""), "i") }];
    const rows = (await AdCampaign.find(q).sort({ updatedAt: -1 }).limit(500).lean()).map(view);
    const status = query.status && STATUSES.includes(query.status) ? query.status : null;
    const ids = rows.map((r) => r.id);
    const totals = await AdStat.aggregate([{ $match: { origin, ad: { $in: ids } } }, { $group: { _id: "$ad", impressions: { $sum: "$impressions" }, clicks: { $sum: "$clicks" } } }]);
    const t = new Map(totals.map((x) => [x._id, x]));
    const out = rows.filter((r) => !status || r.status === status).map((r) => ({ ...r, impressions: t.get(r.id)?.impressions || 0, clicks: t.get(r.id)?.clicks || 0 }));
    const counts = Object.fromEntries(STATUSES.map((s) => [s, rows.filter((r) => r.status === s).length]));
    return { campaigns: out, counts };
}
export const get = async (origin, id) => view(await find(origin, id));

export async function create(origin, body, actor) {
    const data = clean(body);
    const c = await AdCampaign.create({ ...data, origin, status: "draft", createdBy: String(actor || ""), history: [stepOf(actor, null, "draft", "created")] });
    return view(c);
}
export async function update(origin, id, body, actor) {
    const c = await find(origin, id);
    const before = view(c);
    if (before.status === "expired") throw new AdminError("invalid_state", "An expired ad can't be edited: duplicate it instead", 409);
    const data = clean(body, c.toObject());
    const creativeChanged = CREATIVE_FIELDS.some((k) => JSON.stringify(data[k]) !== JSON.stringify(c[k]));
    Object.assign(c, data);
    // a live ad whose text, link or media changed must be approved again before visitors see the new version
    if (creativeChanged && ["scheduled", "active", "paused"].includes(c.status)) {
        c.history.push(stepOf(actor, c.status, "pending", "edited: needs approval again"));
        c.status = "pending";
        c.submittedBy = String(actor || "");
        c.approvedBy = undefined;
    }
    await c.save();
    return view(c);
}
export async function duplicate(origin, id, actor) {
    const c = (await find(origin, id)).toObject();
    const copy = { ...clean(c, null), name: `${c.name} (copy)`.slice(0, 80), startAt: null, endAt: null };
    return create(origin, copy, actor);
}
export async function remove(origin, id, actor) {
    const c = await find(origin, id);
    const s = effectiveStatus(c);
    if (["active", "scheduled", "pending"].includes(s)) throw new AdminError("invalid_state", "Pause or end the ad before deleting it", 409);
    c.isDeleted = true;
    c.history.push(stepOf(actor, c.status, "deleted"));
    await c.save();
    return { id: String(c._id), deleted: true };
}

// draft/rejected → pending → (approve) scheduled|active | (reject) rejected; active|scheduled ⇄ paused; any → expired (end)
export async function transition(origin, id, action, { reason } = {}, actor) {
    const c = await find(origin, id);
    const s = effectiveStatus(c);
    const who = String(actor || "");
    const go = (to, note) => { c.history.push(stepOf(actor, s, to, note)); c.status = to; };
    switch (action) {
        case "submit":
            if (!["draft", "rejected"].includes(s)) throw new AdminError("invalid_state", `A ${s} ad can't be sent for approval`, 409);
            if (!c.placements.length) throw new AdminError("invalid_value", "Pick at least one ad space first");
            c.submittedBy = who; c.rejectedReason = undefined;
            go("pending", reason);
            break;
        case "approve": {
            if (s !== "pending") throw new AdminError("invalid_state", "Only an ad waiting for approval can be approved", 409);
            if (c.submittedBy && c.submittedBy === who) throw new AdminError("four_eyes", "A second admin must approve an ad they did not send", 403);
            if (c.endAt && new Date() >= c.endAt) throw new AdminError("invalid_state", "The end date has passed", 409);
            c.approvedBy = who;
            go(c.startAt && new Date() < c.startAt ? "scheduled" : "active", reason);
            break;
        }
        case "reject":
            if (s !== "pending") throw new AdminError("invalid_state", "Only an ad waiting for approval can be rejected", 409);
            if (!reason || String(reason).trim().length < 5) throw new AdminError("reason_required", "Say why it is rejected");
            c.rejectedReason = String(reason).trim().slice(0, 300);
            go("rejected", reason);
            break;
        case "pause":
            if (!["active", "scheduled"].includes(s)) throw new AdminError("invalid_state", `A ${s} ad can't be paused`, 409);
            go("paused", reason);
            break;
        case "resume":
            if (s !== "paused") throw new AdminError("invalid_state", "Only a paused ad can be resumed", 409);
            go(c.startAt && new Date() < c.startAt ? "scheduled" : "active", reason);
            break;
        case "end":
            if (["expired", "draft", "rejected"].includes(s)) throw new AdminError("invalid_state", `A ${s} ad can't be ended`, 409);
            if (!c.endAt || c.endAt > new Date()) c.endAt = new Date();
            go("expired", reason);
            break;
        case "redraft":
            if (!["rejected", "pending"].includes(s)) throw new AdminError("invalid_state", `A ${s} ad can't go back to draft`, 409);
            go("draft", reason);
            break;
        default:
            throw new AdminError("invalid_value", "action is submit, approve, reject, pause, resume, end or redraft");
    }
    await c.save();
    return view(c);
}

// ── ad spaces ────────────────────────────────────────────────────────────────────────────────────────────────────
export async function slots(origin) {
    const [settings, live] = await Promise.all([
        AdSlotSetting.find({ origin }).lean(),
        AdCampaign.find({ origin, isDeleted: { $ne: true }, status: { $in: ["active", "scheduled"] } }).select("placements status startAt endAt").lean(),
    ]);
    const on = new Map(settings.map((s) => [s.slot, s]));
    const running = new Map();
    for (const c of live) if (effectiveStatus(c) === "active") for (const p of c.placements) running.set(p.slot, (running.get(p.slot) || 0) + 1);
    const [site, member] = await Promise.all([Switches.isOn(origin, "ads_site"), Switches.isOn(origin, "ads_member")]);
    return {
        switches: { ads_site: site, ads_member: member },
        formats: FORMATS,
        noAdZones: NO_AD_ZONES.map(([where, why]) => ({ where, why })),
        slots: SLOTS.map((s) => ({ ...s, on: on.has(s.id) ? Boolean(on.get(s.id).on) : true, activeAds: running.get(s.id) || 0, changedBy: on.get(s.id)?.changedBy || null })),
    };
}
export async function setSlot(origin, slot, { on, reason } = {}, actor) {
    if (!SLOT_BY_ID.has(slot)) throw new AdminError("not_found", "No such ad space", 404);
    if (typeof on !== "boolean") throw bad("on is true or false");
    await AdSlotSetting.updateOne({ origin, slot }, { $set: { on, changedBy: String(actor || ""), reason: reason ? String(reason).slice(0, 300) : undefined } }, { upsert: true });
    return slots(origin);
}

// ── serving ──────────────────────────────────────────────────────────────────────────────────────────────────────
export function creativeOf(c) {
    return {
        campaignId: String(c._id), kind: c.kind, brand: c.advertiser, mark: c.mark || c.advertiser.slice(0, 1), icon: c.icon, art: c.art,
        c1: c.c1, c2: c.c2, title: c.title, body: c.body, cta: c.cta, url: c.url, image: c.image || undefined,
        video: c.video || undefined, videoSecs: c.videoSecs || undefined, points: c.points?.length ? c.points : undefined,
        teenSafe: Boolean(c.teenSafe), demo: Boolean(c.demo),
    };
}
/**
 * What the website (area 'site') or member area (area 'member') shows now. `placements[slot]` is
 *   { format, creatives: [...] }  — the ads for that space, best priority first
 *   null                          — the space is switched off in the ad manager (hide it)
 * Spaces with no live ad are left out, so the page keeps its own default. For teen members (segment 'teen'), and
 * on teen slots, only teen-safe Frequent Research products are returned.
 */
export async function serve(origin, { area = "site", segment = null, device = null } = {}) {
    area = area === "member" ? "member" : "site";
    const sw = area === "member" ? "ads_member" : "ads_site";
    const scope = segment ? { segment } : {};
    if (!(await Switches.isOn(origin, sw, scope))) return { enabled: false, placements: {} };
    const now = new Date();
    const [settings, rows] = await Promise.all([
        AdSlotSetting.find({ origin }).lean(),
        AdCampaign.find({ origin, isDeleted: { $ne: true }, status: { $in: ["active", "scheduled"] }, $and: [{ $or: [{ startAt: null }, { startAt: { $lte: now } }] }, { $or: [{ endAt: null }, { endAt: { $gt: now } }] }] }).lean(),
    ]);
    const off = new Set(settings.filter((s) => s.on === false).map((s) => s.slot));
    const placements = {};
    for (const s of SLOTS) {
        if (s.area !== area) continue;
        if (off.has(s.id)) { placements[s.id] = null; continue; }
        const teenOnly = s.teen || segment === "teen";
        const hits = [];
        for (const c of rows) {
            if (effectiveStatus(c, now) !== "active") continue;
            if (c.demo && process.env.ADS_SERVE_DEMO !== "on") continue; // DEMO ads never reach real visitors
            const p = c.placements.find((x) => x.slot === s.id);
            if (!p) continue;
            if (device && DEVICES.includes(device) && p.devices?.[device] === false) continue;
            if (teenOnly && !(c.kind === "house" && c.teenSafe)) continue;
            if (s.allow === "house" && c.kind !== "house") continue;
            hits.push({ c, p });
        }
        if (!hits.length) continue;
        hits.sort((a, b) => b.p.priority - a.p.priority || new Date(b.c.updatedAt) - new Date(a.c.updatedAt));
        placements[s.id] = { format: s.format, creatives: hits.slice(0, s.max).map(({ c, p }) => ({ ...creativeOf(c), perVisit: p.perVisit || undefined, devices: p.devices })) };
    }
    const out = { enabled: true, placements };
    if (area === "site") {
        if (off.has("anchor")) out.anchor = null;
        else if (placements.anchor) out.anchor = placements.anchor.creatives[0];
        delete placements.anchor;
    }
    return out;
}

// ── counting ─────────────────────────────────────────────────────────────────────────────────────────────────────
const SALT = () => process.env.ADS_HASH_SALT || process.env.JWT_SECRET || "mfr-ads";
const dayOf = (d = new Date()) => d.toISOString().slice(0, 10);
const hits = new Map(); // per-IP budget, so one browser can't inflate the numbers
function allowed(ip, n) {
    const now = Date.now();
    const k = String(ip || "?");
    const e = hits.get(k);
    if (!e || now - e.t > 60_000) { hits.set(k, { t: now, n }); if (hits.size > 50_000) hits.clear(); return true; }
    e.n += n;
    return e.n <= 240;
}
export async function record(origin, body = {}, { ip, area: forcedArea } = {}) {
    const events = Array.isArray(body.events) ? body.events.slice(0, 50) : [];
    if (!events.length || !allowed(ip, events.length)) return { counted: 0 };
    const area = forcedArea || (body.area === "member" ? "member" : "site");
    const day = dayOf();
    const vid = typeof body.vid === "string" && /^[a-z0-9]{8,64}$/.test(body.vid) ? body.vid : null;
    let counted = 0;
    const ops = [];
    const uniques = [];
    for (const e of events) {
        const field = EVENT_TYPES[e?.type];
        const slot = String(e?.slot || "");
        if (!field || !SLOT_BY_ID.has(slot)) continue;
        let ad;
        if (e.campaign && mongoose.isValidObjectId(e.campaign)) ad = String(e.campaign);
        else if (typeof e.creative === "string" && /^[a-z0-9-]{1,40}$/i.test(e.creative)) ad = `cfg:${e.creative}`;
        else continue;
        const page = typeof e.page === "string" ? e.page.slice(0, 120).replace(/[^\w\-/.]/g, "") : "";
        const device = DEVICES.includes(e.device) ? e.device : "desktop";
        ops.push({ updateOne: { filter: { origin, day, ad, slot, page, device, area }, update: { $inc: { [field]: 1 }, $setOnInsert: { origin, day, ad, slot, page, device, area } }, upsert: true } });
        if (vid && field === "impressions") uniques.push({ origin, day, ad, h: crypto.createHmac("sha256", SALT()).update(`${day}:${ad}:${vid}`).digest("hex").slice(0, 32) });
        counted += 1;
    }
    if (ops.length) await AdStat.bulkWrite(ops, { ordered: false });
    if (uniques.length) await AdUnique.insertMany(uniques, { ordered: false }).catch(() => {}); // duplicates = already counted today
    return { counted };
}

// ── reports ──────────────────────────────────────────────────────────────────────────────────────────────────────
const ctr = (c, i) => (i ? Math.round((c / i) * 10000) / 100 : 0);
function range(query = {}) {
    const to = /^\d{4}-\d{2}-\d{2}$/.test(query.to || "") ? query.to : dayOf();
    const from = /^\d{4}-\d{2}-\d{2}$/.test(query.from || "") ? query.from : dayOf(new Date(Date.now() - 29 * 86400000));
    if (from > to) throw bad("from is before to");
    return { from, to };
}
const SUM = { impressions: { $sum: "$impressions" }, clicks: { $sum: "$clicks" }, closes: { $sum: "$closes" }, plays: { $sum: "$plays" }, videoEnds: { $sum: "$videoEnds" }, expands: { $sum: "$expands" } };
const withRates = (r) => ({ ...r, ctr: ctr(r.clicks, r.impressions), engagement: (r.plays || 0) + (r.expands || 0) + (r.clicks || 0) });

export async function analytics(origin, query = {}) {
    const { from, to } = range(query);
    const match = { origin, day: { $gte: from, $lte: to } };
    if (query.area === "site" || query.area === "member") match.area = query.area;
    const group = (key) => AdStat.aggregate([{ $match: match }, { $group: { _id: key, ...SUM } }, { $sort: { impressions: -1 } }]);
    const [total, byAd, byPage, byDevice, bySlot, byDay, uniq] = await Promise.all([
        group(null), group("$ad"), group("$page"), group("$device"), group("$slot"), group("$day"),
        AdUnique.aggregate([{ $match: { origin, day: { $gte: from, $lte: to } } }, { $group: { _id: "$ad", n: { $sum: 1 } } }]),
    ]);
    const u = new Map(uniq.map((x) => [x._id, x.n]));
    const ids = byAd.map((r) => r._id).filter((x) => mongoose.isValidObjectId(x));
    const camps = new Map((await AdCampaign.find({ origin, _id: { $in: ids } }).select("name advertiser kind status startAt endAt demo").lean()).map((c) => [String(c._id), c]));
    const campaigns = byAd.map((r) => {
        const c = camps.get(r._id);
        return withRates({ id: r._id, name: c?.name || (r._id.startsWith("cfg:") ? `Website demo ad: ${r._id.slice(4)}` : "Deleted ad"), advertiser: c?.advertiser || (r._id.startsWith("cfg:") ? r._id.slice(4) : "—"), kind: c?.kind || null, status: c ? effectiveStatus(c) : null, startAt: c?.startAt || null, endAt: c?.endAt || null, demo: c ? Boolean(c.demo) : r._id.startsWith("cfg:"), unique: u.get(r._id) || 0, ...strip(r) });
    });
    const advertisers = Object.values(campaigns.reduce((m, c) => {
        const k = c.advertiser;
        m[k] = m[k] || { advertiser: k, kind: c.kind, campaigns: 0, impressions: 0, clicks: 0, unique: 0, plays: 0, expands: 0, closes: 0, videoEnds: 0 };
        m[k].campaigns += 1;
        for (const f of ["impressions", "clicks", "unique", "plays", "expands", "closes", "videoEnds"]) m[k][f] += c[f] || 0;
        return m;
    }, {})).map(withRates).sort((a, b) => b.impressions - a.impressions);
    const t = total[0] ? strip(total[0]) : { impressions: 0, clicks: 0, closes: 0, plays: 0, videoEnds: 0, expands: 0 };
    return {
        from, to,
        totals: withRates({ ...t, unique: [...u.values()].reduce((a, b) => a + b, 0) }),
        campaigns, advertisers,
        pages: byPage.map((r) => withRates({ page: r._id || "(unknown)", ...strip(r) })),
        devices: byDevice.map((r) => withRates({ device: r._id, ...strip(r) })),
        slots: bySlot.map((r) => withRates({ slot: r._id, page: SLOT_BY_ID.get(r._id)?.page || "", ...strip(r) })),
        daily: byDay.map((r) => withRates({ day: r._id, ...strip(r) })).sort((a, b) => (a.day < b.day ? -1 : 1)),
    };
}
function strip(r) { const { _id, ...rest } = r; return rest; }

const csvCell = (v) => {
    let s = v == null ? "" : String(v);
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; // no formulas when opened in a spreadsheet
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
export async function exportCsv(origin, query = {}) {
    const { from, to } = range(query);
    const rows = await AdStat.find({ origin, day: { $gte: from, $lte: to } }).sort({ day: 1 }).limit(200000).lean();
    const ids = [...new Set(rows.map((r) => r.ad).filter((x) => mongoose.isValidObjectId(x)))];
    const camps = new Map((await AdCampaign.find({ origin, _id: { $in: ids } }).select("name advertiser kind").lean()).map((c) => [String(c._id), c]));
    const head = ["day", "campaign", "advertiser", "type", "ad_space", "page", "device", "area", "impressions", "clicks", "ctr_percent", "video_plays", "video_completions", "expands", "closes"];
    const lines = [head.join(",")];
    for (const r of rows) {
        const c = camps.get(r.ad);
        lines.push([r.day, c?.name || r.ad, c?.advertiser || "", c?.kind || (r.ad.startsWith("cfg:") ? "demo" : ""), r.slot, r.page, r.device, r.area, r.impressions, r.clicks, ctr(r.clicks, r.impressions), r.plays, r.videoEnds, r.expands, r.closes].map(csvCell).join(","));
    }
    return { filename: `mfr-ads-${from}-to-${to}.csv`, csv: lines.join("\n") };
}

// ── demo data for the ad manager (clearly marked DEMO; never approved automatically) ───────────────────────────
export const DEMO_CAMPAIGNS = [
    { name: "DEMO · Brightpath spring courses", advertiser: "Brightpath Academy", kind: "sponsor", category: "Education", title: "Learn a new skill in 15 minutes a day", body: "Bite-size courses in data, design and marketing, with a certificate at the end.", cta: "Start learning", url: "https://example.com/brightpath", mark: "B", icon: "book", art: "stack", c1: "#0EA5A0", c2: "#2F6BFF", points: ["15-minute lessons on any device", "Certificates you can share", "First week free"], placements: [{ slot: "home.feature", priority: 8 }, { slot: "post.inarticle" }, { slot: "connect.note" }] },
    { name: "DEMO · Kiteway budgeting app", advertiser: "Kiteway Wallet", kind: "sponsor", category: "Finance app", title: "See where your money goes, at a glance", body: "A simple budgeting app with goals, reminders and monthly summaries.", cta: "Try Kiteway", url: "https://example.com/kiteway", mark: "K", icon: "wallet", art: "grid", c1: "#2F6BFF", c2: "#14C9B5", placements: [{ slot: "home.note" }, { slot: "rewards.note" }, { slot: "faq.presented" }, { slot: "member.dashboard" }] },
    { name: "DEMO · Ledgerly for small teams (SaaS)", advertiser: "Ledgerly", kind: "sponsor", category: "SaaS", title: "Invoices and expenses for small teams", body: "Send invoices, track expenses and close the month in one place.", cta: "Book a demo", url: "https://example.com/ledgerly", mark: "L", icon: "briefcase", art: "grid", c1: "#0B1E5B", c2: "#E5A100", placements: [{ slot: "pros.pair" }, { slot: "member.referrals" }] },
    { name: "Turn2Opinion cross-promotion", advertiser: "Turn2Opinion", kind: "house", category: "Frequent Research", title: "Two panels, twice the invitations", body: "Turn2Opinion is our sister community for consumers and business professionals.", cta: "Visit Turn2Opinion", url: "https://www.turn2opinion.com/", mark: "T2O", icon: "chat", art: "orbit", c1: "#1E5BFF", c2: "#22D3EE", placements: [{ slot: "anchor" }, { slot: "post.rail" }, { slot: "member.family" }] },
    { name: "Frequent Research company film", advertiser: "Frequent Research", kind: "house", category: "Frequent Research", title: "The research company behind your rewards", body: "ISO-certified market research fieldwork worldwide.", cta: "Meet Frequent Research", url: "https://www.frequentresearch.com/", mark: "FR", icon: "globe", art: "wave", c1: "#0B1E5B", c2: "#FF8A00", video: "/ads/demo/fr-film.mp4", videoSecs: 12, teenSafe: true, placements: [{ slot: "home.video" }, { slot: "trust.note" }, { slot: "teens.note" }] },
];
export async function seedDemo(origin, actor) {
    const made = [];
    for (const d of DEMO_CAMPAIGNS) {
        if (await AdCampaign.exists({ origin, name: d.name, isDeleted: { $ne: true } })) continue;
        made.push(await create(origin, { ...d, demo: true }, actor));
    }
    return { created: made.length, campaigns: made };
}
