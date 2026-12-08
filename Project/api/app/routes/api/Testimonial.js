// Ratings of MyFrequentRewards from the About section of the site ("Rate us", the Reviews page and the testimonials wall).
//
//   GET  /api/v1/testimonial   anyone: the approved ratings, newest first (name as first name + last initial, country)
//   PUT  /api/v1/testimonial   a signed-in adult member: { rate | rating (1-5), message | text }; POST does the same
//
// A new rating waits ("pending") until an admin approves it in MADP (app/admin/ratings.js, contract 1.12.0). A member
// who already has a rating waiting changes that one instead of adding another. Name, country and member type come from
// the account, never from the request. Answers are { status, message, data }.
import express from "express";
import { Testimonial, User } from "../../model/index.js";
import { requireMember } from "../../utils/access.js";

const ok = (res, message, data) => res.json({ status: "success", message, data });
const bad = (res, code, message) => res.status(code).json({ status: "error", message, data: [] });
const wrap = (fn) => (req, res) => Promise.resolve(fn(req, res)).catch((e) => { console.error("testimonial:", e.message); bad(res, 500, "Something went wrong. Please try again."); });
const clean = (s, max) => String(s ?? "").replace(/[<>]/g, "").replace(/\s+/g, " ").trim().slice(0, max);
const MAX_PUBLIC = 100;

const isMinor = (u) => Boolean(u?.isMinor) || /minor|teen/i.test(String(u?.category || ""));
const countryOf = (u) => {
    const list = Array.isArray(u?.address) ? u.address : [];
    const home = list.find((a) => a?.tag === "home") || list[0];
    return String(home?.country || u?.country || "");
};

/** What the public site may show of one approved rating: never the e-mail, phone or full last name. */
export function publicView(t, u) {
    const first = clean(u?.name?.first, 40);
    const last = clean(u?.name?.last, 40);
    const name = [first, last ? `${last[0].toUpperCase()}.` : ""].filter(Boolean).join(" ") || "Member";
    const country = countryOf(u);
    const category = String(u?.category || "");
    return {
        _id: String(t._id), id: String(t._id),
        name, country, category,
        reviewer: { name: { first, last: last ? `${last[0].toUpperCase()}.` : "" }, country, category },
        rate: t.rate, rating: t.rate,
        message: t.message, text: t.message,
        status: "approved",
        createdAt: t.createdAt,
    };
}

const router = express.Router();

router.get("/", wrap(async (req, res) => {
    const rows = await Testimonial.find({ origin: req.origin, $or: [{ status: "approved" }, { status: { $exists: false } }] })
        .sort({ createdAt: -1 }).limit(MAX_PUBLIC).lean();
    const users = await User.find({ _id: { $in: rows.map((r) => r.reviewer) }, origin: req.origin }).select("name category address country").lean();
    const by = new Map(users.map((u) => [String(u._id), u]));
    ok(res, "", rows.map((r) => publicView(r, by.get(String(r.reviewer)))));
}));

const submit = wrap(async (req, res) => {
    if (req.user?.isApp || req.appClient) return bad(res, 403, "Only a member can rate");
    const u = await User.findOne({ _id: req.user?._id, origin: req.origin }).select("name category isMinor").lean();
    if (!u) return bad(res, 401, "Please log in to rate us");
    if (isMinor(u)) return bad(res, 403, "Ratings are for adult members");
    const b = req.body || {};
    const rate = Math.round(Number(b.rate ?? b.rating));
    if (!Number.isInteger(rate) || rate < 1 || rate > 5) return bad(res, 400, "Pick 1 to 5 stars");
    const message = clean(b.message ?? b.text, 600);
    if (message.length < 3) return bad(res, 400, "Please write a few words about your experience");
    const waiting = await Testimonial.findOne({ origin: req.origin, reviewer: u._id, status: "pending" });
    let t;
    if (waiting) {
        waiting.rate = rate;
        waiting.message = message;
        t = await waiting.save();
    } else {
        t = await Testimonial.create({ origin: req.origin, reviewer: u._id, rate, message, status: "pending" });
    }
    ok(res, "Thank you! Your review will appear after a quick check.", { _id: String(t._id), id: String(t._id), status: "pending", rate, message });
});
router.put("/", requireMember, submit);
router.post("/", requireMember, submit);

export default router;
