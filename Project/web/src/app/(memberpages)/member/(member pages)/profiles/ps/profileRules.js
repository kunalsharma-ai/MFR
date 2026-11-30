
// Primary profiles (Kunal, 30 Nov 2026): the ones flagged isPrimary in the super admin console. The API flags the
// About You profiles itself when nothing is flagged in the database yet. Until a profile list with flags has been read
// these slugs are the primary ones (each panel names them a little differently; Teens: teen-basic, teen-education).
export const CORE_SLUGS = ['basic', 'teen-basic', 'educational', 'education', 'teen-education', 'professional', 'financial', 'finance', 'banking-financial-services'];
let PRIMARY = null;
/** Reads the isPrimary flags from a profile list (POST /api/v1/profile) and returns the list unchanged. */
export function learnPrimary(list) {
  if (!Array.isArray(list) || !list.length) return list;
  const flagged = list.filter((p) => p && p.isPrimary === true).map((p) => p.slug);
  PRIMARY = flagged.length ? new Set(flagged) : null;
  return list;
}
export const isCore = (slug) => (PRIMARY ? PRIMARY.has(slug) : CORE_SLUGS.includes(slug));

// ---- Cards of the Survey section. The points of a card (set in the admin: Profiles / Surveys) decide its tab:
// more than HIGH_REWARD_ABOVE_POINTS points -> "High Reward", that many or fewer -> "Short Surveys". Profiles taken as surveys and real surveys alike.
export const HIGH_REWARD_ABOVE_POINTS = 50;
export const isHighReward = (points) => Number(points) > HIGH_REWARD_ABOVE_POINTS;
// what a profile pays when the admin has not set points on it
export const DEFAULT_PROFILE_POINTS = 50;
/** number of questions of a profile record: every page lists its title first, then its questions */
export const questionCountOf = (p) => (p?.pages || []).reduce((n, pg) => n + Math.max(0, (pg?.length || 1) - 1), 0);
// Kunal, 30 Nov 2026: a profile survey card of 15 questions or more is a High Reward (70 points); a shorter one is a Short
// Survey (50 points). Points set on the profile in the admin win. The API sends the same number (api/app/member/profilePoints.js).
export const HIGH_REWARD_MIN_QUESTIONS = 15;
export const HIGH_REWARD_PROFILE_POINTS = 70;
export const profilePointsOf = (p) => {
  const set = Number(p?.points);
  if (Number.isFinite(set) && set > 0) return set;
  return questionCountOf(p) >= HIGH_REWARD_MIN_QUESTIONS ? HIGH_REWARD_PROFILE_POINTS : DEFAULT_PROFILE_POINTS;
};

// sign-up interest id (CONSUMER_INTERESTS in the sign-up site)  ->  profile slugs (Profile.slug in the database)
export const INTEREST_PROFILES = {
  family: ['parenting'],
  shopping: ['shopping', 'fashion-apparel'],
  tech: ['tech', 'consumer-electronics', 'technology-digital-services'],
  auto: ['automobile', 'automotive-mobility'],
  finance: ['banking-financial-services'],
  travel: ['travel', 'travel-tourism'],
  media: ['entertainment-media', 'game', 'gaming-esports'],
  beauty: ['beauty', 'beauty-personal-care'],
  food: ['lifestyle-food', 'food-beverages', 'restaurants-food-delivery'],
  pets: ['home-pet', 'pets-animal-care'],
  sports: ['sports', 'sports-physical-fitness'],
  health: ['health', 'health-wellness'],
};

const pct = (p) => Math.max(0, Number(p?.status) || 0);

// The saved answer comes back as one string (a single interest) or a list.
export const normalizeInterests = (raw) => [...new Set([].concat(raw ?? []).map((x) => String(x).trim()).filter(Boolean))];

const doneOf = (p) => pct(p) >= 100;
// the primary profiles in the order the admin set (the API sends the list by sortOrder), never alphabetical
const coreOf = (list) => list.filter((p) => isCore(p?.slug));

/** true when every basic profile this member has is complete (also when they have none). */
export const basicsDone = (all) => coreOf(Array.isArray(all) ? all : []).every(doneOf);
/** the first basic profile that is not complete yet, or null. */
export const nextBasic = (all) => coreOf(Array.isArray(all) ? all : []).find((p) => !doneOf(p)) || null;

/** all = the profile list from POST /api/v1/profile; returns the profiles to list: the basics first, then the others. */
export function visibleProfiles(all, interests = [], minStatus = 0) {
  const list = Array.isArray(all) ? all : [];
  const wanted = new Set(normalizeInterests(interests).flatMap((i) => INTEREST_PROFILES[i] || []));
  const noInterests = wanted.size === 0; // nothing to filter by: list every other profile
  const extras = list.filter((p) => !isCore(p.slug) && (noInterests || pct(p) >= minStatus || wanted.has(p.slug)));
  return [...coreOf(list), ...extras];
}
