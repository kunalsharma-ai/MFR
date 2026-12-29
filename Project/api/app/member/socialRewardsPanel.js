// What Social Media Rewards (socialRewards.js) needs from this panel: its official accounts, its points ledger, the
// screenshot store it shares with the older follow requests, and whether a teen may take part.
import { Reward, SocialFollow } from "../model/index.js";
import { family } from "../teen/family.js";
import { platformOf } from "./socialLinks.js";
export { removeShot, shotForMadp, storeShot } from "../utils/socialShots.js";

// the pages linked on the website; MADP can change them
export const ACCOUNTS = [
    { platform: "instagram", url: "https://www.instagram.com/myfrequentrewards/" },
    { platform: "facebook", url: "https://www.facebook.com/myfrequentreswards/" },
    { platform: "linkedin", url: "https://www.linkedin.com/company/myfrequentrewards" },
    { platform: "youtube", url: "https://www.youtube.com/@MyFrequentRewards" },
    { platform: "x", url: "https://x.com/MFR_Community" },
];

/** A teen takes part only with the guardian's consent. */
export const guardianAgreed = async (req) => (await family(req)).ready === true;

/** Whether the member already claimed this page on the older "follow us" card. */
export async function legacyFollow(origin, user, platform) {
    const rows = await SocialFollow.find({ origin, user, status: { $in: ["pending", "approved"] }, isDeleted: { $ne: true } }).select("platform").lean();
    return rows.some((r) => platformOf(r.platform) === platform);
}

/** One credited line per transaction id (unique user + origin + key). false = it was already there. */
export async function creditPoints({ origin, user, txId, points, title }) {
    const key = { origin, user, key: `social-reward:${txId.toLowerCase()}` };
    try {
        const r = await Reward.updateOne(key, { $setOnInsert: { ...key, category: "social", name: title, points, remarks: txId, isActive: true, isDeleted: false } }, { upsert: true });
        return r.upsertedCount > 0;
    } catch (e) {
        if (e?.code === 11000) return false; // a second call at the same moment
        throw e;
    }
}
