// Points and Quality Score for completed profiles, settled on the server.
//
// Until Nov 2026 both were paid from the browser: the Profiles page called PUT /api/v1/rewards for each completed
// profile and then wrote a new qualityScore with PUT /api/v1/me. The QA check found (BUG-06) header Points and the
// Reward balance staying at 0 while the Profiles page counted 390 points, and (BUG-07) the Quality Score going up by 2
// for one completed profile: two screens (and the page's own effect after a save) each ran the read-add-write in the
// browser, so the same profile was counted twice, and a payment the browser never made was never made at all.
//
// settleProfiles(req) runs on every read of the member's points (GET /me/points, /rewards, the engagement ledger):
//   - every profile that is 100% complete and has no Reward yet gets one (key "profile:<slug>", unique per member,
//     so two requests at once still pay once). A profile completed as a survey is paid by its response instead.
//   - every completed profile adds 1 to the Quality Score once. The profile's slug is added to User.qualityCredited
//     in the same atomic update that raises the score, so the score can never go up twice for one profile.
import mongoose from "mongoose";
import { Reward, Response, Profile, User, Answers, QualityEvent } from "../model/index.js";
import profileController from "../controller/Profile.js";
import { withRequest } from "../utils/requestContext.js";
import { registerReconciler, entries as ledgerEntries, balances as ledgerBalances } from "../engagement/ledger.js";

export { DEFAULT_PROFILE_POINTS } from "./profilePoints.js";
import { profilePoints } from "./profilePoints.js";
import { getSettings as qualitySettings } from "../engagement/qualitySettings.js";
const slugOf = (s) => String(s ?? "").trim().toLowerCase();
const oid = (id) => new mongoose.Types.ObjectId(String(id));

async function completedSlugs(req) {
    // Issue #165: completion is counted per segment (controller/Profile.js); a member known only by id (the ledger's
    // reconcilers) gets the segment from their account
    if (req?.user && !req.user.category) {
        const u = await User.findOne({ _id: req.user._id, origin: req.origin }).select("category").lean();
        if (u?.category) req.user = { ...req.user, category: u.category };
    }
    const status = await withRequest(req, async () => {
        profileController.request = req;
        return profileController.status();
    });
    const map = status && !Array.isArray(status) ? status : {};
    return Object.entries(map).filter(([, v]) => Number(v) >= 100).map(([k]) => slugOf(k)).filter(Boolean);
}

async function payProfiles(uid, origin, done, actor, category = "", refused = []) {
    const keys = done.map((s) => `profile:${s}`);
    const [have, responses, profiles] = await Promise.all([
        Reward.find({ user: uid, origin, key: { $in: keys } }).select("key points isActive isDeleted").lean(),
        // Issue #172: only a response that carried points pays the profile instead; one with 0 points left it unpaid
        Response.find({ user: uid, origin, status: "complete", "survey.slug": { $in: done }, points: { $gt: 0 } }).select("survey.slug").lean(),
        Profile.find({ slug: { $in: done }, origin, isDeleted: { $ne: true } }).select("slug name points pages isPrimary category").lean(),
    ]);
    const paid = new Map(have.map((r) => [r.key, r]));
    const asSurvey = new Set(responses.map((r) => slugOf(r?.survey?.slug)));
    let n = 0;
    for (const slug of done) {
        const key = `profile:${slug}`;
        if (asSurvey.has(slug)) continue;
        // the member's own segment's profile (Consumer and Professional share slugs, with their own points)
        const p = profiles.find((x) => slugOf(x.slug) === slug && slugOf(x.category) === slugOf(category)) || profiles.find((x) => slugOf(x.slug) === slug);
        const points = profilePoints(p || { slug });
        const name = String(p?.name || slug).trim();
        const filter = { user: uid, key, origin };
        const had = paid.get(key);
        if (had) {
            // Issue #175: an older build wrote a 0-point reward for a profile finished as a survey card with a 0-point
            // response (PUT /api/v1/rewards). That row counted as "paid", so the profile never paid. It now gets the
            // profile's points, once (the update only matches while the row still has 0). A reward switched off or
            // deleted by an admin is left as it is.
            if (Number(had.points) > 0 || points <= 0 || had.isActive === false || had.isDeleted === true) continue;
            const r = await Reward.updateOne({ ...filter, points: 0, isActive: { $ne: false }, isDeleted: { $ne: true } }, {
                $set: { points, name, remarks: `Profile completed: ${name} [profile:${slug}]` },
            });
            if (r.modifiedCount) n += 1;
            continue;
        }
        try {
            const r = await Reward.updateOne(filter, {
                $setOnInsert: {
                    ...filter, category: "profile", name, points,
                    remarks: `Profile completed: ${name} [profile:${slug}]`,
                    isActive: true, isDeleted: false,
                    created: { By: actor, From: "server" },
                },
            }, { upsert: true });
            if (r.upsertedCount) n += 1;
        } catch (e) {
            if (e?.code !== 11000) throw e;
            // a duplicate key usually means a parallel request paid it. When no reward row exists afterwards,
            // another unique index on Reward (one this code never declared, left in the shared database) refused the
            // insert. That used to pass silently: Quality Score went up, the points never came. Say so, loudly.
            if (!(await Reward.exists(filter))) {
                const index = JSON.stringify(e?.keyPattern || e?.keyValue || {});
                refused.push({ slug, index });
                console.error(`PROFILE NOT PAID: the Reward collection refused ${key} for member ${uid} (${origin}): duplicate key on ${index}. Drop that index; Reward must only be unique on { user, key, origin }.`);
            }
        }
    }
    return n;
}

// The browser used to keep the counted items in the answer "quality-credited". Those are carried over once, without
// raising the score again, so nothing counted before is counted a second time.
async function seedCredited(uid, origin) {
    const u = await User.findOne({ _id: uid, origin }).select("+qualityCredited").lean();
    if (!u) return null;
    if (Array.isArray(u.qualityCredited)) return u.qualityCredited;
    const a = await Answers.findOne({ user: String(uid), question: "quality-credited", origin }).select("+answer").lean();
    const legacy = [...new Set([].concat(a?.answer ?? []).map(slugOf).filter(Boolean))];
    await User.updateOne({ _id: uid, origin, qualityCredited: { $exists: false } }, { $set: { qualityCredited: legacy } });
    const again = await User.findOne({ _id: uid, origin }).select("+qualityCredited").lean();
    return again?.qualityCredited || legacy;
}

async function creditQuality(uid, origin, keys, names = {}) {
    const counted = await seedCredited(uid, origin);
    if (!counted) return 0;
    // the brand's quality settings from MADP (engagement/qualitySettings.js): points per profile and per survey, the
    // scale and the starting score. Without them +1 each, 0-200 and 100, as before. An item worth 0 is still marked as
    // counted, so raising the number later never pays old completions.
    const qs = await qualitySettings(origin);
    const QUALITY_MAX = qs.scale;
    const QUALITY_DEFAULT = qs.startScore;
    let n = 0;
    for (const k of keys.filter((x) => !counted.includes(x))) {
        const add = k.startsWith("survey:") ? qs.perSurvey : qs.perProfile;
        // one atomic update per item: the filter only matches while the item is not counted yet
        const after = await User.findOneAndUpdate(
            { _id: uid, origin, qualityCredited: { $ne: k } },
            [{
                $set: {
                    qualityScore: { $min: [QUALITY_MAX, { $add: [{ $ifNull: ["$qualityScore", QUALITY_DEFAULT] }, add] }] },
                    qualityCredited: { $concatArrays: [{ $ifNull: ["$qualityCredited", []] }, [k]] },
                },
            }],
            { new: true, projection: { qualityScore: 1 } },
        ).lean();
        if (!after) continue;
        if (!add) continue;
        n += 1;
        // Issue #107: the Quality page's Score history lists each change, so every +1 is logged (QualityEvent)
        const to = Number(after.qualityScore) || 0;
        const survey = k.startsWith("survey:");
        const slug = survey ? k.slice(7) : k;
        await QualityEvent.create({
            origin, user: uid, rule: survey ? "survey_complete" : "profile_complete",
            delta: to >= QUALITY_MAX ? 0 : add, from: to >= QUALITY_MAX ? to : to - add, to,
            note: String(names[slug] || slug).slice(0, 120), survey: slug.slice(0, 80), actor: "system",
        }).catch((e) => console.error("quality event not logged:", e.message));
    }
    return n;
}

// Quality items: each completed profile once (key = its slug) and each other completed survey once
// (key = "survey:<slug>"). A profile answered as a survey card is the same item as the profile: the browser used to
// count it as both "<slug>" and "survey:<slug>", which was one of the ways a single completion added 2.
async function qualityKeys(uid, origin, done) {
    const [responses, profiles] = await Promise.all([
        Response.find({ user: uid, origin, status: "complete", isDeleted: { $ne: true } }).select("survey.slug survey.name").lean(),
        Profile.find({ origin, isDeleted: { $ne: true } }).select("slug name").lean(),
    ]);
    const profileSlugs = new Set(profiles.map((p) => slugOf(p.slug)));
    const names = {};
    for (const p of profiles) names[slugOf(p.slug)] = p.name;
    const keys = new Set(done);
    for (const r of responses) {
        const s = slugOf(r?.survey?.slug);
        if (!s) continue;
        if (!names[s] && r?.survey?.name) names[s] = r.survey.name;
        keys.add(profileSlugs.has(s) ? s : `survey:${s}`);
    }
    return { keys: [...keys], names };
}

// one run at a time per member, and not again within a few seconds (several screens read the points together)
const recent = new Map();
const SETTLE_MS = 3000;

export async function settleProfiles(req, { force = false } = {}) {
    if (!req?.user?._id || !req.origin) return { paid: 0, quality: 0 };
    const k = `${req.origin}:${req.user._id}`;
    const r = recent.get(k);
    // Issue #106: a forced settle (right after answers were saved) must look again, even when another read settled a
    // moment ago: it waits for a run already going and then runs once more, so a profile completed now is paid now.
    if (r?.pending) {
        if (!force) return r.pending;
        await r.pending.catch(() => {});
    } else if (r && !force && Date.now() - r.at < SETTLE_MS) return r.result;
    const pending = (async () => {
        try {
            const done = await completedSlugs(req);
            const uid = oid(req.user._id);
            const refused = [];
            const paid = done.length ? await payProfiles(uid, req.origin, done, req.user._id, req.user.category, refused) : 0;
            const q = await qualityKeys(uid, req.origin, done);
            const quality = await creditQuality(uid, req.origin, q.keys, q.names);
            return { paid, quality, refused };
        } catch (e) {
            console.error("settleProfiles failed:", e.message);
            return { paid: 0, quality: 0, error: e.message };
        }
    })();
    recent.set(k, { pending, at: Date.now() });
    const result = await pending;
    recent.set(k, { result, at: Date.now() });
    if (recent.size > 5000) for (const [key, v] of recent) if (Date.now() - v.at > SETTLE_MS) recent.delete(key);
    return result;
}

// The same, for a member the server knows only by id (the engagement ledger's reconcilers get (user, origin)).
export const settleProfilesFor = (user, origin) => settleProfiles({ user: { _id: String(user._id) }, origin, headers: {} });
registerReconciler(settleProfilesFor);

// Issue #154: one completion step for every way a profile or survey is finished (PATCH /me/profile, PATCH /me/survey,
// PATCH /survey/response). It settles right away (pays the profile once, adds the Quality Score point once) and answers
// with the numbers every screen reads (Reward points, Recent rewards, Activity, the Prize Machine), worked out from the
// same ledger, so the browser never has to pay or settle anything itself.
export async function settleCompletion(req) {
    const settled = await settleProfiles(req, { force: true });
    const out = { paid: settled.paid, quality: settled.quality, earned: null, qualityScore: null };
    try {
        const [list, u] = await Promise.all([
            ledgerEntries({ _id: req.user._id }, req.origin),
            User.findOne({ _id: req.user._id, origin: req.origin }).select("qualityScore").lean(),
        ]);
        out.earned = ledgerBalances(list).earned;
        out.qualityScore = u?.qualityScore ?? null;
    } catch (e) {
        console.error("completion summary failed:", e.message);
    }
    return out;
}

// Issue #172: why a profile is or is not paid, for the signed-in member (GET /api/v1/me/profile-status). QA kept seeing
// "quality went up, points did not" without a way to tell which step stopped. One row per profile of the member's own
// segment: how complete the server counts it, the questions it still waits for, and whether (and how) it was paid.
export async function explainProfiles(req) {
    if (!req?.user?._id || !req.origin) return [];
    const settled = await settleProfiles(req, { force: true });
    const refusedBy = new Map((settled?.refused || []).map((r) => [r.slug, r.index]));
    if (!req.user.category) {
        const u = await User.findOne({ _id: req.user._id, origin: req.origin }).select("category").lean();
        if (u?.category) req.user = { ...req.user, category: u.category };
    }
    const category = slugOf(req.user.category);
    const uid = oid(req.user._id);
    const [profiles, status, rewards, responses] = await Promise.all([
        Profile.find({ origin: req.origin, isActive: true, isDeleted: { $ne: true }, ...(category ? { category } : {}) }).select("slug name points pages isPrimary sortOrder").sort({ sortOrder: 1, _id: 1 }).lean(),
        withRequest(req, async () => { profileController.request = req; return profileController.status(); }),
        Reward.find({ user: uid, origin: req.origin, category: "profile" }).select("key points isActive isDeleted createdAt").lean(),
        Response.find({ user: uid, origin: req.origin, status: "complete" }).select("survey.slug points").lean(),
    ]);
    const map = status && !Array.isArray(status) ? status : {};
    const missingOf = await withRequest(req, async () => { profileController.request = req; return profileController.missingAll(); });
    const out = [];
    for (const p of profiles) {
        const slug = slugOf(p.slug);
        const completion = Number(map[p.slug] ?? map[slug]) || 0;
        const reward = rewards.find((r) => r.key === `profile:${slug}`);
        const resp = responses.find((r) => slugOf(r?.survey?.slug) === slug);
        const missing = completion >= 100 ? [] : (missingOf[p.slug] || missingOf[slug] || []);
        let paid = "no";
        if (reward && reward.isActive !== false && reward.isDeleted !== true) paid = "profile";
        else if (reward) paid = "payment switched off or deleted";
        else if (resp && Number(resp.points) > 0) paid = "survey response";
        else if (refusedBy.has(slug)) paid = `refused by the database (duplicate key on ${refusedBy.get(slug)})`;
        else if (completion >= 100 && settled?.error) paid = `payment failed: ${settled.error}`;
        out.push({
            slug, name: p.name, completion, missing,
            points: reward ? Number(reward.points) || 0 : resp && Number(resp.points) > 0 ? Number(resp.points) : profilePoints(p),
            paid, paidAt: reward?.createdAt || null,
        });
    }
    return out;
}
