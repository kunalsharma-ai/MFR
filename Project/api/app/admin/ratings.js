// Member ratings in MADP (MADP Panel API Contract 1.12.0, admin.ratings).
//
// Members rate MyFrequentRewards from the About section of the site (1 to 5 stars and a few words, PUT or POST
// /api/v1/testimonial, routes/api/Testimonial.js). A rating waits until an admin approves it; only approved ratings are
// in the public list the site shows. MADP lists them here and approves or rejects each one with a reason. Either decision
// can be reversed later (an approved rating can be taken down). No points move.
import mongoose from "mongoose";
import { Testimonial, User } from "../model/index.js";
import { AdminError } from "./http.js";
import { maskEmail } from "./mask.js";

const oid = (v) => new mongoose.Types.ObjectId(String(v));
const isId = (v) => /^[a-f0-9]{24}$/i.test(String(v || ""));
const STATUSES = ["pending", "approved", "rejected"];
// ratings saved before statuses existed were added by an admin and already shown on the site: they count as approved
const STATUS_OF = { $ifNull: ["$status", "approved"] };
const statusIs = (s) => (s === "approved" ? { $or: [{ status: "approved" }, { status: { $exists: false } }] } : { status: s });
const short = (u) => [u?.name?.first, u?.name?.last ? `${String(u.name.last)[0]}.` : ""].filter(Boolean).join(" ") || "Member";
const countryOf = (u) => {
    const list = Array.isArray(u?.address) ? u.address : [];
    const home = list.find((a) => a?.tag === "home") || list[0];
    return String(home?.country || u?.country || "").slice(0, 60);
};

function view(t, u) {
    return {
        id: String(t._id),
        member: u
            ? { id: String(u._id), name: short(u), email: maskEmail(u.mail), segment: String(u.category || ""), country: countryOf(u) }
            : { id: String(t.reviewer || ""), name: "Member", email: "", segment: "", country: "" },
        rating: Math.max(1, Math.min(5, Math.round(Number(t.rate)) || 1)),
        message: String(t.message || ""),
        status: t.status || "approved",
        createdAt: t.createdAt,
        decidedAt: t.decidedAt || null,
        decidedBy: t.decidedBy || null,
        reason: t.reason || "",
    };
}

async function people(origin, rows) {
    const ids = rows.map((r) => r.reviewer).filter((v) => isId(v));
    const users = ids.length ? await User.find({ _id: { $in: ids.map(oid) }, origin }).select("name mail category address country").lean() : [];
    return new Map(users.map((u) => [String(u._id), u]));
}

/** One page of ratings, newest first. status: pending (default), approved, rejected or all; rating: 1-5; member. */
export async function list(origin, q = {}) {
    const status = String(q.status || "pending");
    if (status !== "all" && !STATUSES.includes(status)) throw new AdminError("invalid_value", `status is ${STATUSES.join(", ")} or all`);
    const page = Math.max(1, Math.floor(Number(q.page)) || 1);
    const pageSize = Math.min(100, Math.max(1, Math.floor(Number(q.limit)) || 50));
    const base = { origin };
    if (q.member !== undefined && q.member !== "") {
        if (!isId(q.member)) throw new AdminError("invalid_value", "member is a member id");
        base.reviewer = oid(q.member);
    }
    const f = { ...base };
    if (status !== "all") Object.assign(f, statusIs(status));
    if (q.rating !== undefined && q.rating !== "") {
        const n = Number(q.rating);
        if (!Number.isInteger(n) || n < 1 || n > 5) throw new AdminError("invalid_value", "rating is 1 to 5");
        f.rate = n;
    }
    const [rows, total, counts, avg] = await Promise.all([
        Testimonial.find(f).sort({ createdAt: -1, _id: -1 }).skip((page - 1) * pageSize).limit(pageSize).lean(),
        Testimonial.countDocuments(f),
        Testimonial.aggregate([{ $match: base }, { $group: { _id: STATUS_OF, n: { $sum: 1 } } }]),
        Testimonial.aggregate([{ $match: { ...base, ...statusIs("approved") } }, { $group: { _id: null, a: { $avg: "$rate" } } }]),
    ]);
    const by = await people(origin, rows);
    return {
        total, page, pageSize,
        counts: Object.fromEntries(STATUSES.map((s) => [s, counts.find((c) => c._id === s)?.n || 0])),
        average: avg[0]?.a != null ? Math.round(avg[0].a * 10) / 10 : null,
        items: rows.map((r) => view(r, by.get(String(r.reviewer)))),
    };
}

/** One rating. */
export async function get(origin, id) {
    if (!isId(id)) throw new AdminError("not_found", "Not found", 404);
    const t = await Testimonial.findOne({ _id: oid(id), origin }).lean();
    if (!t) throw new AdminError("not_found", "Not found", 404);
    return view(t, (await people(origin, [t])).get(String(t.reviewer)));
}

/** Approve (shown on the site) or reject (hidden), with a reason. The same decision twice is refused. */
export async function decide(origin, id, { decision, reason } = {}, actor) {
    if (!isId(id)) throw new AdminError("not_found", "Not found", 404);
    if (!["approve", "reject"].includes(decision)) throw new AdminError("invalid_value", "decision is approve or reject");
    if (!reason || String(reason).trim().length < 5) throw new AdminError("reason_required", "A reason is required");
    const t = await Testimonial.findOne({ _id: oid(id), origin }).lean();
    if (!t) throw new AdminError("not_found", "Not found", 404);
    const before = t.status || "approved";
    const status = decision === "approve" ? "approved" : "rejected";
    if (before === status) throw new AdminError("bad_transition", `This rating is already ${status}`, 409);
    const upd = await Testimonial.updateOne(
        { _id: t._id, origin, ...(t.status ? { status: t.status } : { status: { $exists: false } }) },
        { $set: { status, decidedAt: new Date(), decidedBy: String(actor || "madp").slice(0, 120), reason: String(reason).trim().slice(0, 500) } },
    );
    if (!upd.modifiedCount) throw new AdminError("conflict", "Someone else changed this rating; reload it", 409);
    return { id: String(t._id), member: String(t.reviewer || ""), before: { status: before }, after: { status } };
}
