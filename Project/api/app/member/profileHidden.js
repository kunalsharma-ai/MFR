// Issue #162: "once all visible questions are answered, the profile should submit, no matter if there is a hidden
// question or a question with no options". The profile form tells the server which questions of the profile it could
// not show this member (PATCH /api/v1/me/profile?profile=<slug> with _hidden: [names]); those stop holding the profile
// back. They are kept on the member as "<slug>:<question>" marks (User.profileNA) and read by profile completion
// (controller/Profile.js). A real answer to a marked question still counts.
//
// Guard rails, so the marks cannot be used to skip a profile: only questions of that profile (the member's own segment),
// only ones the member has not answered, and never more than half of the profile's own (top-level) questions.
// Issue #165: follow-up questions (they have a parent question) are not capped. The form hides them whenever the answer
// above them offers nothing, and in many profiles they are most of the questions: a member who answered every question
// they were shown had the whole hidden list ignored and the profile stayed incomplete.
import { Profile, User, Question } from "../model/index.js";

const tidy = (n) => String(n ?? "").trim().toLowerCase();
const filled = (v) => !(v === null || v === undefined || v === "" || (Array.isArray(v) && v.every((x) => x === null || x === undefined || x === "")));

async function memberCategory(req) {
    if (req.user?.category) return tidy(req.user.category);
    const u = await User.findOne({ _id: req.user._id, origin: req.origin }).select("category").lean();
    return tidy(u?.category);
}

export async function markHidden(req, slug, names, answers = {}) {
    if (!req?.user?._id || !slug || !Array.isArray(names)) return [];
    const category = await memberCategory(req);
    const profiles = await Profile.find({ origin: req.origin, isDeleted: { $ne: true } }).select("slug pages category").lean();
    const same = profiles.filter((p) => tidy(p.slug) === tidy(slug));
    const profile = same.find((p) => tidy(p.category) === category) || (category ? null : same[0]);
    if (!profile) return [];
    const inProfile = new Set((profile.pages || []).flatMap((p) => (Array.isArray(p) ? p.slice(1) : [])).map(tidy).filter(Boolean));
    const answered = new Set(Object.entries(answers || {}).filter(([, v]) => filled(v)).map(([k]) => tidy(k)));
    const asked = [...new Set(names.filter((n) => typeof n === "string").map(tidy))].filter((n) => inProfile.has(n) && !answered.has(n));
    if (!asked.length) return [];
    // which of the profile's questions are follow-ups (any live copy of the name has a parent)
    const qs = await Question.find({ origin: req.origin, name: { $in: [...inProfile] }, isActive: { $ne: false }, isDeleted: { $ne: true } }).select("name parent").lean();
    const followUp = new Set(qs.filter((q) => tidy(q.parent)).map((q) => tidy(q.name)));
    const topLevel = [...inProfile].filter((n) => !followUp.has(n));
    const askedTop = asked.filter((n) => !followUp.has(n));
    if (askedTop.length > Math.ceil(topLevel.length / 2)) {
        console.warn(`profile ${profile.slug}: ${askedTop.length} of ${topLevel.length} top-level questions sent as hidden, ignored`);
        return [];
    }
    const marks = asked.map((n) => `${profile.slug}:${n}`);
    await User.updateOne({ _id: req.user._id, origin: req.origin }, { $addToSet: { profileNA: { $each: marks } } });
    return marks;
}
