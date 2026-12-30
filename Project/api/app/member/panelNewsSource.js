// What is new for one member of this panel (panelNews.js): the dates of surveys and profiles that came after `from` and that
// they can still do. The same rules as the Surveys page (controller/Response.js mySurveys) and the pop-up for unfinished
// profiles (profilePromptPending.js). Dates only: no name leaves this file.
import mongoose from "mongoose";
import { Profile, Response, Survey } from "../model/index.js";
import { openCards } from "../admin/partnerSurveys.js";
import { pendingFor } from "./profilePromptPending.js";

const live = { isActive: { $ne: false }, isDeleted: { $ne: true } };
const low = (v) => String(v ?? "").trim().toLowerCase();

export async function newSurveys({ origin, user }, from, now) {
    const [invited, cards] = await Promise.all([
        Response.find({ origin, user: new mongoose.Types.ObjectId(String(user._id)), status: "invited", createdAt: { $gte: from }, ...live }).select("survey.slug createdAt").limit(200).lean(),
        openCards(origin, user._id, now), // a partner's survey sent by MADP
    ]);
    const open = invited.length
        ? new Set((await Survey.find({ origin, category: low(user.category), slug: { $in: invited.map((r) => r.survey?.slug).filter(Boolean) }, status: "active", ...live }).select("slug active").lean())
            .filter((s) => (!s.active?.from || s.active.from <= now) && (!s.active?.to || s.active.to >= now)).map((s) => s.slug))
        : new Set();
    return [...invited.filter((r) => open.has(r.survey?.slug)), ...cards.filter((c) => c.status === "open" && c.createdAt >= from)].map((r) => r.createdAt);
}

export async function newProfiles(req, from) {
    // openedAt: when a profile made in MADP was switched on; one from the question bank is open when it is made
    const fresh = await Profile.find({ origin: req.origin, category: low(req.user.category), ...live, $or: [{ openedAt: { $gte: from } }, { openedAt: null, createdAt: { $gte: from } }] }).select("slug openedAt createdAt").lean();
    if (!fresh.length) return [];
    const todo = new Set((await pendingFor(req))?.open || []);
    return fresh.filter((p) => todo.has(p.slug)).map((p) => p.openedAt || p.createdAt);
}
