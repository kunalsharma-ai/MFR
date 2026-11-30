// What completing a profile pays (Kunal, 30 Nov 2026).
//   - points set on the profile in the super admin console always win
//   - a primary profile (Basic, Educational, Professional, Financial) pays the default, 50
//   - every other profile is a survey card on the member's Surveys page: 15 questions or more is a High Reward and pays
//     70, a shorter one is a Short Survey and pays 50
// The member site uses the same rule (web .../profiles/ps/profileRules.js profilePointsOf) and shows what the API sends.
export const DEFAULT_PROFILE_POINTS = 50;
export const HIGH_REWARD_PROFILE_POINTS = 70;
export const HIGH_REWARD_MIN_QUESTIONS = 15;
const PRIMARY_SLUGS = new Set(["basic", "educational", "professional", "financial", "teen-basic", "teen-education"]);

export const questionCount = (p) => (Array.isArray(p?.pages) ? p.pages : []).reduce((n, pg) => n + (Array.isArray(pg) ? Math.max(0, pg.length - 1) : 0), 0);
export const isPrimaryProfile = (p) => p?.isPrimary === true || PRIMARY_SLUGS.has(String(p?.slug || "").toLowerCase());

export function profilePoints(p) {
    if (Number.isInteger(p?.points) && p.points >= 0) return p.points;
    if (isPrimaryProfile(p)) return DEFAULT_PROFILE_POINTS;
    return questionCount(p) >= HIGH_REWARD_MIN_QUESTIONS ? HIGH_REWARD_PROFILE_POINTS : DEFAULT_PROFILE_POINTS;
}
