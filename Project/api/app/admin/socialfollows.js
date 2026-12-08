// Social follow verification from MADP (MADP Panel API Contract 1.11.0, admin.social_follows).
//
// Members send the handle they follow MFR with and a screenshot (POST /api/v1/follow-social/verify,
// routes/api/Socials.js). MADP lists those requests here, shows the screenshot and approves or rejects each one with a
// reason. Approving credits the page's points once as a Reward line (category "social", key "social:<request id>"), so
// the member's balance (engagement/ledger.js) and MADP's ledger both show it. An approved request is final. The panel's
// own /admin/socials page decides through the same decide().
import fs from "fs";
import path from "path";
import mongoose from "mongoose";
import { SocialFollow, Reward, User } from "../model/index.js";
import { AdminError } from "./http.js";
import { maskEmail } from "./mask.js";
import { findShot } from "../utils/socialShots.js";

const oid = (v) => new mongoose.Types.ObjectId(String(v));
const isId = (v) => /^[a-f0-9]{24}$/i.test(String(v || ""));
const STATUSES = ["pending", "approved", "rejected"];
const live = { isDeleted: { $ne: true } };
const short = (u) => [u?.name?.first, u?.name?.last ? `${String(u.name.last)[0]}.` : ""].filter(Boolean).join(" ") || "Member";
const MIME = { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", gif: "image/gif" };
const MAX_SHOT = 5 * 1024 * 1024;

function view(f, u) {
    return {
        id: String(f._id),
        member: u ? { id: String(u._id), name: short(u), email: maskEmail(u.mail) } : { id: String(f.user), name: "Member", email: "" },
        platform: f.platform,
        handle: f.socialId || "",
        status: f.status,
        points: Number(f.points) || 0,
        hasScreenshot: !!f.screenshot,
        createdAt: f.createdAt,
        decidedAt: f.decidedAt || null,
        decidedBy: f.decidedBy || null,
        reason: f.reason || "",
    };
}

/** One page of requests. status: pending (default, oldest first), approved, rejected or all (newest first). */
export async function list(origin, q = {}) {
    const status = String(q.status || "pending");
    if (status !== "all" && !STATUSES.includes(status)) throw new AdminError("invalid_value", `status is ${STATUSES.join(", ")} or all`);
    const page = Math.max(1, Math.floor(Number(q.page)) || 1);
    const pageSize = Math.min(100, Math.max(1, Math.floor(Number(q.limit)) || 50));
    const base = { origin, ...live };
    if (q.member !== undefined && q.member !== "") {
        if (!isId(q.member)) throw new AdminError("invalid_value", "member is a member id");
        base.user = oid(q.member);
    }
    const f = { ...base, ...(status === "all" ? {} : { status }), ...(q.platform ? { platform: String(q.platform).trim().toLowerCase() } : {}) };
    const [rows, total, counts, platforms] = await Promise.all([
        SocialFollow.find(f).sort({ createdAt: status === "pending" ? 1 : -1, _id: 1 }).skip((page - 1) * pageSize).limit(pageSize).lean(),
        SocialFollow.countDocuments(f),
        SocialFollow.aggregate([{ $match: base }, { $group: { _id: "$status", n: { $sum: 1 } } }]),
        SocialFollow.distinct("platform", base),
    ]);
    const users = await User.find({ _id: { $in: rows.map((r) => r.user) }, origin }).select("name mail").lean();
    const by = new Map(users.map((u) => [String(u._id), u]));
    return {
        total, page, pageSize,
        counts: Object.fromEntries(STATUSES.map((s) => [s, counts.find((c) => c._id === s)?.n || 0])),
        platforms: platforms.filter(Boolean).sort(),
        items: rows.map((r) => view(r, by.get(String(r.user)))),
    };
}

function screenshotOf(name) {
    const file = name ? findShot(name) : "";
    if (!file || fs.statSync(file).size > MAX_SHOT) return null;
    const ext = path.extname(file).slice(1).toLowerCase();
    return { contentType: MIME[ext] || "application/octet-stream", data: fs.readFileSync(file).toString("base64") };
}

/** One request with its screenshot (base64), for MADP to show next to the decision. */
export async function get(origin, id) {
    if (!isId(id)) throw new AdminError("not_found", "Not found", 404);
    const f = await SocialFollow.findOne({ _id: oid(id), origin, ...live }).lean();
    if (!f) throw new AdminError("not_found", "Not found", 404);
    const u = await User.findOne({ _id: f.user, origin }).select("name mail").lean();
    let screenshot = null;
    try { screenshot = screenshotOf(f.screenshot); } catch { screenshot = null; }
    return { ...view(f, u), screenshot };
}

/**
 * Approve (credits the points once) or reject, with a reason. An approved request can't be changed. `by` is who decided:
 * "madp:<admin id>" from MADP, "panel:<member id>" from the panel's own admin page.
 */
export async function decide(origin, id, { decision, reason } = {}, by) {
    if (!isId(id)) throw new AdminError("not_found", "Not found", 404);
    const want = String(decision || "").toLowerCase();
    const status = want === "approve" || want === "approved" ? "approved" : want === "reject" || want === "rejected" ? "rejected" : "";
    if (!status) throw new AdminError("invalid_value", "decision is approve or reject");
    if (!reason || String(reason).trim().length < 5) throw new AdminError("reason_required", "A reason is required");
    const f = await SocialFollow.findOne({ _id: oid(id), origin, ...live }).lean();
    if (!f) throw new AdminError("not_found", "Not found", 404);
    if (f.status === "approved") throw new AdminError("bad_transition", "This request was already approved and its points credited", 409);
    if (f.status === status) throw new AdminError("bad_transition", `Already ${status}`, 409);
    const upd = await SocialFollow.updateOne(
        { _id: f._id, origin, status: f.status },
        { $set: { status, decidedAt: new Date(), decidedBy: String(by || "madp").slice(0, 120), reason: String(reason).trim().slice(0, 500) } },
    );
    if (!upd.modifiedCount) throw new AdminError("conflict", "Someone else changed this request; reload it", 409);
    let credited = false;
    if (status === "approved" && Number(f.points) > 0) {
        const filter = { user: f.user, key: `social:${String(f._id)}`, origin };
        try {
            const r = await Reward.updateOne(filter, { $setOnInsert: { ...filter, category: "social", name: `Social follow: ${f.platform}`, points: Math.round(Number(f.points)), remarks: String(f.socialId || "").slice(0, 200), isActive: true, isDeleted: false } }, { upsert: true });
            credited = r.upsertedCount > 0;
        } catch (e) {
            if (e?.code !== 11000) throw e;
        }
    }
    return { id: String(f._id), member: String(f.user), before: { status: f.status }, after: { status }, points: Number(f.points) || 0, credited };
}
