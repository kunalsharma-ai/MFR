// Issue #162: "once all visible questions are answered, the profile should submit, no matter if there is a hidden
// question or a question with no options". The profile form tells the server which questions of the profile it could
// not show this member (PATCH /api/v1/me/profile?profile=<slug> with _hidden: [names]); those stop holding the profile
// back. They are kept on the member as "<slug>:<question>" marks (User.profileNA) and read by profile completion
// (controller/Profile.js). A real answer to a marked question still counts.
//
// Guard rails, so the marks cannot be used to skip a profile: only questions of that profile, only ones the member has
// not answered, and never more than half of the profile's questions in one profile.
import { Profile, User } from "../model/index.js";

const tidy = (n) => String(n ?? "").trim().toLowerCase();
const filled = (v) => !(v === null || v === undefined || v === "" || (Array.isArray(v) && v.every((x) => x === null || x === undefined || x === "")));

export async function markHidden(req, slug, names, answers = {}) {
    if (!req?.user?._id || !slug || !Array.isArray(names)) return [];
    const profiles = await Profile.find({ origin: req.origin, isDeleted: { $ne: true } }).select("slug pages").lean();
    const profile = profiles.find((p) => tidy(p.slug) === tidy(slug));
    if (!profile) return [];
    const inProfile = new Set((profile.pages || []).flatMap((p) => (Array.isArray(p) ? p.slice(1) : [])).map(tidy).filter(Boolean));
    const answered = new Set(Object.entries(answers || {}).filter(([, v]) => filled(v)).map(([k]) => tidy(k)));
    const asked = [...new Set(names.filter((n) => typeof n === "string").map(tidy))].filter((n) => inProfile.has(n) && !answered.has(n));
    if (!asked.length) return [];
    if (asked.length > Math.ceil(inProfile.size / 2)) {
        console.warn(`profile ${profile.slug}: ${asked.length} of ${inProfile.size} questions sent as hidden, ignored`);
        return [];
    }
    const marks = asked.map((n) => `${profile.slug}:${n}`);
    await User.updateOne({ _id: req.user._id, origin: req.origin }, { $addToSet: { profileNA: { $each: marks } } });
    return marks;
}
