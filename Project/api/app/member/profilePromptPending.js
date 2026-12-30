// What the "please finish your profile" pop-up (profilePrompt.js) needs from this panel: how many required questions the
// member still has to answer in the profiles that are open to them, and the first of those profiles.
// The About You lock (aboutYou.js) decides what is open; missingAll() leaves out optional questions and the ones this
// member is never shown.
import { Reward } from "../model/index.js";
import profileController from "../controller/Profile.js";
import { withRequest } from "../utils/requestContext.js";
import { aboutYouState } from "./aboutYou.js";
import { family } from "../teen/family.js";

export const DEFAULT_TEXT = {
    title: "Hi {name}, please complete your profile",
    message: "A few of your profile questions are still waiting for an answer. Please complete them so we can send you surveys that suit you.",
    button: "Complete now",
};
export const EXTRA_CATEGORIES = [];

const low = (v) => String(v ?? "").trim().toLowerCase();

/** { left, slug, open: the slugs that can be done now } for this member, or null when they must not be asked (a teen without the guardian's consent). */
export async function pendingFor(req) {
    if (low(req.user.category).includes("minor") && !(await family(req)).ready) return null;
    const [state, missing, rewards] = await Promise.all([
        aboutYouState(req),
        withRequest(req, () => { profileController.request = req; return profileController.missingAll(); }),
        Reward.find({ user: req.user._id, origin: req.origin, category: "profile", isActive: { $ne: false }, isDeleted: { $ne: true } }).select("key").lean(),
    ]);
    const paid = new Set(rewards.map((r) => low(r.key))); // a paid profile stays complete, as on the member's screens
    const waiting = state.profiles
        .filter((p) => (state.complete || state.isAboutYou(p.slug)) && !paid.has(`profile:${low(p.slug)}`))
        .map((p) => ({ slug: p.slug, left: (missing[p.slug] || []).length }))
        .filter((p) => p.left > 0);
    return { left: waiting.reduce((n, p) => n + p.left, 0), slug: waiting[0]?.slug || null, open: waiting.map((p) => p.slug) };
}
