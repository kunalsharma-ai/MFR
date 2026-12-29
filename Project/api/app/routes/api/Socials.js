// Follow MFR on social media, for bonus points (Dec 2026). The panel's /admin/socials page already called these routes,
// but this API never had them, so nothing a member sent was saved and the page stayed empty. Ported from the MHO
// backend (routes/api/Socials.js), which runs the same flow.
//
//   GET  /api/v1/socials                       MFR's pages to follow; for a signed-in member each with their own status
//   POST /api/v1/socials                       admin: every page, active or not (Edit Socials list)
//   PUT  /api/v1/socials        and /:id       admin: add a page / change one (platform, url, icon, iconspecs.color, points)
//   GET  /api/v1/socials/:id                   admin: one page
//   POST /api/v1/follow-social/verify          member: platform, socialId, screenshot (JPG, PNG or WebP, up to 5 MB)
//   GET  /api/v1/follow-social/verify          member: their own requests; admin: every request
//   PATCH and PUT /api/v1/follow-social/verify/:id   admin: { status: "approve" | "reject", reason? }; approving credits once
//   GET  /api/v1/follow-social/screenshot/:id  admin: the screenshot of a request
// MADP lists and decides the same requests over the panel token (admin/socialfollows.js, Panel API Contract 1.11.0).
// Answers are { status, message, data }.
import express from "express";
import crypto from "crypto";
import mongoose from "mongoose";
import { Social, SocialFollow, User } from "../../model/index.js";
import { requireAdmin, requireMember } from "../../utils/access.js";
import { readShot, storeShot } from "../../utils/socialShots.js";
import { decide } from "../../admin/socialfollows.js";
import { AdminError } from "../../admin/http.js";
import { replacesFollowCard } from "../../member/socialRewards.js";

// A signed-in member when a valid token comes with the call; anyone otherwise (a bad token is ignored, not refused).
function optionalMember(req, res, next) {
    if (!(req.headers.authorization ?? req.cookies?.authorization)) return next();
    const quiet = { status: () => quiet, json: () => { req.user = undefined; next(); }, set: () => quiet, cookie: () => quiet, clearCookie: () => quiet };
    return requireMember(req, quiet, next);
}

const ok = (res, message, data) => res.json({ status: "success", message, data });
const bad = (res, code, message) => res.status(code).json({ status: "error", message, data: [] });
const wrap = (fn) => (req, res) => Promise.resolve(fn(req, res)).catch((e) => { console.error("socials:", e.message); bad(res, 500, "Something went wrong. Please try again."); });
const live = { isActive: { $ne: false }, isDeleted: { $ne: true } };
const norm = (v) => String(v ?? "").trim().toLowerCase();

// MFR's official pages (the website's footer, Project/frontend-1/src/data/site.js), used until an admin sets them
export const DEFAULT_SOCIALS = [
    { platform: "Instagram", url: "https://www.instagram.com/myfrequentrewards/", icon: "fa-instagram", iconspecs: { color: "#E1306C" }, points: 50 },
    { platform: "Facebook", url: "https://www.facebook.com/myfrequentreswards/", icon: "fa-facebook", iconspecs: { color: "#1877F2" }, points: 50 },
    { platform: "LinkedIn", url: "https://www.linkedin.com/company/myfrequentrewards", icon: "fa-linkedin", iconspecs: { color: "#0A66C2" }, points: 50 },
    { platform: "YouTube", url: "https://www.youtube.com/@MyFrequentRewards", icon: "fa-youtube", iconspecs: { color: "#FF0033" }, points: 50 },
    { platform: "Twitter", url: "https://x.com/MFR_Community", icon: "fa-x-twitter", iconspecs: { color: "#111111" }, points: 50 },
];
async function pagesFor(origin) {
    let rows = await Social.find({ origin, ...live }).sort({ sortOrder: 1, createdAt: 1 }).lean();
    if (!rows.length && !(await Social.exists({ origin }))) {
        await Social.insertMany(DEFAULT_SOCIALS.map((s, i) => ({ ...s, origin, sortOrder: i })));
        rows = await Social.find({ origin, ...live }).sort({ sortOrder: 1, createdAt: 1 }).lean();
    }
    return rows;
}
const page = (s) => ({ _id: s._id, platform: s.platform, url: s.url, link: s.url, icon: s.icon, iconspecs: s.iconspecs || {}, points: Number(s.points) || 0, isActive: s.isActive !== false });

export const socials = express.Router();
socials.get("/", optionalMember, wrap(async (req, res) => {
    const rows = (await pagesFor(req.origin)).map(page);
    if (req.user?._id) {
        const mine = await SocialFollow.find({ origin: req.origin, user: req.user._id, ...live }).sort({ createdAt: -1 }).lean();
        for (const r of rows) {
            const last = mine.find((m) => m.platform === norm(r.platform));
            const approved = mine.some((m) => m.platform === norm(r.platform) && m.status === "approved");
            r.status = approved ? "approved" : last?.status || "";
        }
    }
    ok(res, "", rows);
}));
socials.post("/", requireAdmin, wrap(async (req, res) => {
    await pagesFor(req.origin);
    ok(res, "", (await Social.find({ origin: req.origin, isDeleted: { $ne: true } }).select("+isActive").sort({ sortOrder: 1, createdAt: 1 }).lean()).map(page));
}));
const fields = (b = {}) => {
    const out = {};
    if (b.platform !== undefined) out.platform = String(b.platform).trim().slice(0, 60);
    if (b.url !== undefined) {
        const u = String(b.url).trim();
        if (u && !/^https:\/\/[^\s]+$/i.test(u)) throw Object.assign(new Error("The URL must start with https://"), { code: 422 });
        out.url = u;
    }
    if (b.icon !== undefined) out.icon = String(b.icon).trim().slice(0, 60);
    if (b.iconspecs?.color !== undefined) out["iconspecs.color"] = String(b.iconspecs.color).trim().slice(0, 30);
    if (b.points !== undefined) {
        const n = Number(b.points);
        if (!Number.isFinite(n) || n < 0 || n > 100000) throw Object.assign(new Error("Points must be a number from 0 to 100000"), { code: 422 });
        out.points = n;
    }
    if (b.isActive !== undefined) out.isActive = b.isActive !== false && b.isActive !== "false";
    return out;
};
const save = (id) => wrap(async (req, res) => {
    let f;
    try { f = fields(req.body); } catch (e) { return bad(res, e.code || 422, e.message); }
    if (!id(req)) {
        if (!f.platform) return bad(res, 422, "Please give the platform name.");
        const doc = await Social.create({ ...f, origin: req.origin, iconspecs: { color: f["iconspecs.color"] || "" } });
        return ok(res, "Social page added.", [page(doc.toObject())]);
    }
    if (!mongoose.isValidObjectId(id(req))) return bad(res, 404, "Not found");
    const doc = await Social.findOneAndUpdate({ _id: id(req), origin: req.origin }, { $set: f }, { new: true }).lean();
    if (!doc) return bad(res, 404, "Not found");
    ok(res, "Social page saved.", [page(doc)]);
});
socials.put("/", requireAdmin, save((req) => req.body?._id));
socials.put("/:id", requireAdmin, save((req) => req.params.id));
socials.get("/:id", requireAdmin, wrap(async (req, res) => {
    if (!mongoose.isValidObjectId(req.params.id)) return bad(res, 404, "Not found");
    const doc = await Social.findOne({ _id: req.params.id, origin: req.origin }).lean();
    return doc ? ok(res, "", page(doc)) : bad(res, 404, "Not found");
}));

// ---- follow requests ---------------------------------------------------------------------------------------------------
const TYPES = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };
const MAX = 5 * 1024 * 1024;
const row = (f, u) => ({
    _id: f._id, platform: f.platform, socialId: f.socialId, status: f.status, points: f.points, screenshot: f.screenshot || "",
    createdAt: f.createdAt, updatedAt: f.updatedAt, verifiedAt: f.decidedAt || null,
    user: String(f.user), created: { By: u ? { _id: String(u._id), name: u.name, mail: u.mail } : { _id: String(f.user) } },
});

export const follow = express.Router();
follow.post("/verify", requireMember, wrap(async (req, res) => {
    if (await replacesFollowCard(req)) return bad(res, 409, "This has moved: please use the Social Media Rewards page.");
    const platform = norm(req.body?.platform);
    const socialId = String(req.body?.socialId ?? "").trim();
    const shot = req.files?.screenshot;
    const pages = await pagesFor(req.origin);
    const target = pages.find((p) => norm(p.platform) === platform);
    if (!target) return bad(res, 422, "Please choose one of our social pages.");
    if (!socialId || socialId.length > 200) return bad(res, 422, "Please enter your username or profile link.");
    if (!shot || Array.isArray(shot)) return bad(res, 422, "Please attach one screenshot.");
    const ext = TYPES[shot.mimetype];
    if (!ext) return bad(res, 422, "The screenshot must be a JPG, PNG or WebP image.");
    if (shot.size > MAX || shot.data?.length > MAX) return bad(res, 422, "The screenshot is too large. Please keep it under 5 MB.");
    const open = await SocialFollow.findOne({ origin: req.origin, user: req.user._id, platform, status: { $in: ["pending", "approved"] }, ...live }).lean();
    if (open?.status === "approved") return bad(res, 409, "This follow is already verified and rewarded.");
    if (open?.status === "pending") return bad(res, 409, "Your request for this page is waiting for verification.");
    const name = `${crypto.randomBytes(12).toString("hex")}.${ext}`;
    try {
        await storeShot(name, shot);
    } catch (e) {
        console.error("socials: the screenshot could not be stored:", e.message);
        return bad(res, 500, "Your screenshot could not be saved. Please try again in a few minutes.");
    }
    const doc = await SocialFollow.create({ origin: req.origin, user: req.user._id, platform, socialId, screenshot: name, points: Number(target.points) || 0, status: "pending" });
    ok(res, "Sent for verification. An admin will review it soon.", [row(doc.toObject())]);
}));
follow.get("/verify", requireMember, wrap(async (req, res) => {
    const q = { origin: req.origin, ...live, ...(req.isAdmin ? {} : { user: req.user._id }) };
    const list = await SocialFollow.find(q).sort({ createdAt: -1 }).limit(2000).lean();
    const users = await User.find({ _id: { $in: [...new Set(list.map((f) => String(f.user)))] } }).select("name mail").lean();
    const by = Object.fromEntries(users.map((u) => [String(u._id), u]));
    ok(res, "", list.map((f) => row(f, by[String(f.user)])));
}));
// The panel's own admin page. Same rules as MADP (admin/socialfollows.js): approving credits once; approved is final.
const decideHere = wrap(async (req, res) => {
    const status = String(req.body?.status || "");
    const reason = String(req.body?.reason || "").trim() || `Set to ${status} on the panel's admin page`;
    try {
        const data = await decide(req.origin, req.params.id, { decision: status, reason }, `panel:${req.user?._id}`);
        ok(res, data.after.status === "approved" ? "Approved. The points were credited." : "Rejected.", data);
    } catch (e) {
        if (e instanceof AdminError) return bad(res, e.status === 400 ? 422 : e.status, e.message);
        throw e;
    }
});
follow.patch("/verify/:id", requireAdmin, decideHere);
follow.put("/verify/:id", requireAdmin, decideHere);
follow.get("/screenshot/:id", requireAdmin, wrap(async (req, res) => {
    if (!mongoose.isValidObjectId(req.params.id)) return bad(res, 404, "Not found");
    const f = await SocialFollow.findOne({ _id: req.params.id, origin: req.origin }).lean();
    const shot = f?.screenshot ? await readShot(f.screenshot) : null;
    if (!shot) return bad(res, 404, "Not found");
    res.set("Cache-Control", "private, no-store");
    res.type(shot.contentType).send(shot.data);
}));
