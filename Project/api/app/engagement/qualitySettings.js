// Quality score settings of one brand (MADP Panel API Contract 1.7.0, capability admin.quality_settings).
//
// MADP's Quality thresholds screen sets them after two MADP admins approved the change: the scale (highest score),
// the starting score of a new member, the tiers, and what a finished profile and a completed survey add. Without a
// stored document every value is what this backend always used, so nothing changes until MADP sends settings.
// Scores already earned are never recomputed: new numbers apply from then on.
import { QualitySetting } from "../model/index.js";
import { setStartScore } from "../utils/qualityStart.js";
import { config } from "./config.js";

// What this backend always used: 0-200, start 100, the tiers of the engagement config (ENGAGEMENT_CONFIG), and +1 for
// every completed profile and every other completed survey (member/profileCredit.js).
export const defaults = () => ({
    scale: 200,
    startScore: 100,
    tiers: [...(config().quality?.tiers || [])].sort((a, b) => a.min - b.min).map(({ key, label, min }) => ({ key, label, min })),
    perProfile: 1,
    perSurvey: 1,
});

export class SettingsError extends Error {
    constructor(message) { super(message); this.code = "invalid_value"; }
}

const int = (v, name, min, max) => {
    const n = Number(v);
    if (!Number.isInteger(n) || n < min || n > max) throw new SettingsError(`${name} is a whole number from ${min} to ${max}`);
    return n;
};

/** Checks and normalises a settings body. Throws SettingsError with a plain message. */
export function validate(b = {}) {
    const scale = int(b.scale, "scale", 10, 1000);
    const startScore = int(b.startScore, "startScore", 0, scale);
    const perProfile = int(b.perProfile, "perProfile", 0, 50);
    const perSurvey = int(b.perSurvey, "perSurvey", 0, 50);
    if (!Array.isArray(b.tiers) || b.tiers.length < 1 || b.tiers.length > 8) throw new SettingsError("tiers is a list of 1 to 8 tiers");
    const tiers = b.tiers.map((t, i) => {
        const key = String(t?.key || "").trim().toLowerCase();
        const label = String(t?.label || "").trim();
        if (!/^[a-z][a-z0-9_-]{0,23}$/.test(key)) throw new SettingsError(`tier ${i + 1}: key is letters, digits, - or _`);
        if (!label || label.length > 40) throw new SettingsError(`tier ${i + 1}: label is 1 to 40 characters`);
        return { key, label, min: int(t?.min, `tier ${i + 1} min`, 0, scale) };
    });
    if (tiers[0].min !== 0) throw new SettingsError("the first tier starts at 0");
    tiers.forEach((t, i) => { if (i && t.min <= tiers[i - 1].min) throw new SettingsError("each tier starts higher than the one before"); });
    if (new Set(tiers.map((t) => t.key)).size !== tiers.length) throw new SettingsError("two tiers have the same key");
    return { scale, startScore, tiers, perProfile, perSurvey };
}

const pick = (d) => ({ scale: d.scale, startScore: d.startScore, tiers: d.tiers.map(({ key, label, min }) => ({ key, label, min })), perProfile: d.perProfile, perSurvey: d.perSurvey });

const cache = new Map(); // origin -> { at, value }
const TTL = 30_000;

/** The last settings read for a brand, without a database read (the built-in values until getSettings ran). */
export function cachedSettings(origin) {
    return cache.get(origin)?.value || { ...pick(defaults()), stored: false, updatedAt: null };
}

/** The settings of a brand, with `stored: false` when MADP never set them. Cached for 30 seconds. */
export async function getSettings(origin, { fresh = false } = {}) {
    const hit = cache.get(origin);
    if (!fresh && hit && Date.now() - hit.at < TTL) return hit.value;
    const doc = await QualitySetting.findOne({ origin }).lean();
    const value = doc ? { ...pick(doc), stored: true, updatedAt: doc.updatedAt || null } : { ...pick(defaults()), stored: false, updatedAt: null };
    cache.set(origin, { at: Date.now(), value });
    setStartScore(origin, value.startScore);
    return value;
}

/** Store new settings for a brand (MADP only). Answers { before, after }. */
export async function putSettings(origin, body = {}, actor) {
    const next = validate(body);
    const reason = String(body.reason || "").trim().slice(0, 500);
    if (reason.length < 5) throw Object.assign(new SettingsError("A reason is required"), { code: "reason_required" });
    const before = await getSettings(origin, { fresh: true });
    await QualitySetting.updateOne(
        { origin },
        { $set: { ...next, reason, approvedBy: String(body.approvedBy || "").slice(0, 80), actor: String(actor || "").slice(0, 80) }, $setOnInsert: { origin } },
        { upsert: true },
    );
    cache.delete(origin);
    const after = await getSettings(origin, { fresh: true });
    const { stored: _s, updatedAt: _u, ...b } = before;
    const { stored: _s2, updatedAt: _u2, ...a } = after;
    return { before: b, after: a };
}

/** The tier a score falls in, with the next one and how far it is. */
export function tierOf(score, tiers = defaults().tiers) {
    const list = [...tiers].sort((a, b) => a.min - b.min);
    let i = 0;
    list.forEach((t, k) => { if (score >= t.min) i = k; });
    return { tier: list[i] || null, index: i, next: list[i + 1] || null, toNext: list[i + 1] ? Math.max(0, list[i + 1].min - score) : 0 };
}

/**
 * The atomic updates that add `add` to a member's score without passing the scale: a member without a score starts at
 * the starting score, then $inc, then anything above the scale is cut back.
 */
export function scoreUpdates(who, add, { scale = 200, startScore = 100 } = {}) {
    return [
        { filter: { ...who, qualityScore: { $exists: false } }, update: { $set: { qualityScore: startScore } } },
        { filter: { ...who }, update: { $inc: { qualityScore: Number(add) || 0 } } },
        { filter: { ...who, qualityScore: { $gt: scale } }, update: { $set: { qualityScore: scale } } },
    ];
}

/** Load every brand's stored settings once at start-up, so the starting score is known before the first sign-up. */
export async function warmQualitySettings() {
    const docs = await QualitySetting.find({}).select("origin").lean();
    for (const d of docs) await getSettings(d.origin, { fresh: true });
    return docs.length;
}
