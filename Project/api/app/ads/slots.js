// Every ad space on MyFrequentRewards (website and member area). The ad manager only lets a campaign into a slot listed
// here; the website's own copy of this list is Project/frontend-1/src/ads/config.js (PLACEMENTS) and the member area's
// is Project/web/src/ads/slots.js. Keep the three in step when a slot is added.
//
// size: the box the ad renders in (CSS pixels, width × height; "fluid" = the content column's width).
// allow: 'any' = paid advertisers and Frequent Research products, 'house' = Frequent Research products only.
// Ads are never placed inside a survey, a form, sign-up, log-in, password pages, legal pages or a redemption step.
export const FORMATS = {
    note: { label: "Native note (one line between sections)", motion: "static", image: false },
    feature: { label: "Feature card (image or short video + text)", motion: "subtle / video on tap", image: true },
    family: { label: "Frequent Research family row (up to 4 products)", motion: "static", image: false },
    pair: { label: "Two partner cards side by side", motion: "subtle", image: true },
    infeed: { label: "Sponsored card inside a list (blog posts, surveys)", motion: "subtle", image: true },
    inarticle: { label: "Card inside an article", motion: "subtle", image: true },
    rail: { label: "Side column card (desktop only)", motion: "subtle", image: true },
    reads: { label: "From our partners (three text links)", motion: "static", image: false },
    presented: { label: "Presented by (section sponsorship)", motion: "static", image: false },
    anchor: { label: "Bottom bar, once per visit, closable", motion: "slides in once", image: false },
};

const S = (id, area, page, section, format, size, extra = {}) => ({ id, area, page, section, format, size, allow: "any", max: 1, ...extra });

export const SLOTS = [
    // public website
    S("home.feature", "site", "Home", "After the live numbers band", "feature", { desktop: "1060 × 300", tablet: "fluid × 300", mobile: "fluid × 420" }),
    S("home.family", "site", "Home", "After the journey path", "family", { desktop: "1180 × 250", tablet: "fluid × 250 (swipe)", mobile: "fluid × 300 (swipe)" }, { allow: "house", max: 4 }),
    S("home.note", "site", "Home", "After the payout fan", "note", { desktop: "980 × 70", tablet: "fluid × 70", mobile: "fluid × 120" }),
    S("home.video", "site", "Home", "After member voices", "feature", { desktop: "1060 × 300", tablet: "fluid × 300", mobile: "fluid × 420" }),
    S("how.note", "site", "How it works", "After the journey", "note", { desktop: "980 × 70", tablet: "fluid × 70", mobile: "fluid × 120" }),
    S("how.feature", "site", "How it works", "After notifications", "feature", { desktop: "1060 × 220", tablet: "fluid × 220", mobile: "fluid × 420" }),
    S("rewards.note", "site", "Rewards", "After the reward explorer", "note", { desktop: "980 × 70", tablet: "fluid × 70", mobile: "fluid × 120" }),
    S("rewards.pair", "site", "Rewards", "Before reward stories", "pair", { desktop: "2 × 520 × 140", tablet: "2 × fluid × 140", mobile: "fluid × 2 × 150" }, { max: 2 }),
    S("consumers.feature", "site", "Consumers", "After the interest mosaic", "feature", { desktop: "1060 × 220", tablet: "fluid × 220", mobile: "fluid × 420" }),
    S("consumers.note", "site", "Consumers", "Before consumer reviews", "note", { desktop: "980 × 70", tablet: "fluid × 70", mobile: "fluid × 120" }),
    S("pros.feature", "site", "Professionals", "After the industry grid", "feature", { desktop: "1060 × 300", tablet: "fluid × 300", mobile: "fluid × 420" }),
    S("pros.pair", "site", "Professionals", "Before professional reviews", "pair", { desktop: "2 × 520 × 150", tablet: "2 × fluid × 150", mobile: "fluid × 2 × 150" }, { max: 2 }),
    S("teens.note", "site", "Teens", "After the parent notebook", "note", { desktop: "980 × 70", tablet: "fluid × 70", mobile: "fluid × 120" }, { allow: "house", teen: true }),
    S("trust.note", "site", "Trust & safety", "After the privacy vault", "note", { desktop: "980 × 70", tablet: "fluid × 70", mobile: "fluid × 120" }, { allow: "house" }),
    S("join.feature", "site", "Who can join", "After the interest mosaic", "feature", { desktop: "1060 × 220", tablet: "fluid × 220", mobile: "fluid × 420" }),
    S("join.family", "site", "Who can join", "After the department wheel", "family", { desktop: "1180 × 250", tablet: "fluid × 250 (swipe)", mobile: "fluid × 300 (swipe)" }, { allow: "house", max: 4 }),
    S("about.note", "site", "About us", "After the ISO medals", "note", { desktop: "980 × 70", tablet: "fluid × 70", mobile: "fluid × 120" }, { allow: "house" }),
    S("about.video", "site", "About us", "After the ISO medals (spare)", "feature", { desktop: "1060 × 300", tablet: "fluid × 300", mobile: "fluid × 420" }, { allow: "house" }),
    S("reviews.feature", "site", "Ratings & reviews", "After 'rate us' (never between reviews)", "feature", { desktop: "1060 × 220", tablet: "fluid × 220", mobile: "fluid × 420" }),
    S("connect.note", "site", "Scan & connect", "Before the closing band", "note", { desktop: "980 × 70", tablet: "fluid × 70", mobile: "fluid × 120" }),
    S("faq.presented", "site", "FAQ", "Under the search box in the page header", "presented", { desktop: "auto × 34", tablet: "auto × 34", mobile: "fluid × 58" }),
    S("faq.note", "site", "FAQ", "After the questions", "note", { desktop: "980 × 70", tablet: "fluid × 70", mobile: "fluid × 120" }),
    S("contact.note", "site", "Contact", "After the contact form, before support FAQs", "note", { desktop: "980 × 70", tablet: "fluid × 70", mobile: "fluid × 120" }),
    S("blog.note", "site", "Blog list", "Under the editor's pick", "note", { desktop: "980 × 70", tablet: "fluid × 70", mobile: "fluid × 120" }),
    S("blog.infeed", "site", "Blog list", "Inside the post grid, positions 4 and 11", "infeed", { desktop: "1 grid card (≈ 480 × 460)", tablet: "1 grid card", mobile: "1 card (fluid × 440)" }, { max: 2 }),
    S("post.inarticle", "site", "Blog article", "After chapter 2", "inarticle", { desktop: "760 × 130", tablet: "fluid × 130", mobile: "fluid × 200" }),
    S("post.rail", "site", "Blog article", "Side column under Share (desktop)", "rail", { desktop: "260 × 300", tablet: "hidden", mobile: "hidden" }),
    S("post.reads", "site", "Blog article", "End of the article", "reads", { desktop: "760 × 190", tablet: "fluid × 190", mobile: "fluid × 350" }, { max: 3 }),
    S("404.family", "site", "Page not found", "Under the links", "family", { desktop: "1180 × 250", tablet: "fluid × 250", mobile: "fluid × 300" }, { allow: "house", max: 4 }),
    S("anchor", "site", "Every page except forms, legal and teen pages", "Bottom bar after half the page is read", "anchor", { desktop: "620 × 64", tablet: "620 × 64", mobile: "fluid × 64" }),
    // member area (signed in). Teens: Frequent Research products only, on every slot.
    S("member.dashboard", "member", "Member dashboard", "Under the main cards, above activity", "note", { desktop: "fluid × 72", tablet: "fluid × 72", mobile: "fluid × 120" }),
    S("member.surveys", "member", "Surveys list", "Between survey cards (after the 3rd), never inside a survey", "infeed", { desktop: "1 card", tablet: "1 card", mobile: "1 card" }),
    S("member.rewards", "member", "Rewards", "Bottom of the catalogue, away from Redeem buttons", "pair", { desktop: "2 × fluid × 140", tablet: "2 × fluid × 140", mobile: "fluid × 2 × 150" }, { max: 2 }),
    S("member.referrals", "member", "Referrals", "Under the invite link", "feature", { desktop: "fluid × 220", tablet: "fluid × 220", mobile: "fluid × 400" }),
    S("member.family", "member", "Member dashboard", "Bottom of the dashboard", "family", { desktop: "fluid × 250", tablet: "fluid × 250 (swipe)", mobile: "fluid × 300 (swipe)" }, { allow: "house", max: 4 }),
];

export const SLOT_BY_ID = new Map(SLOTS.map((s) => [s.id, s]));
// Pages and steps that never carry ads, and why (shown in the ad manager)
export const NO_AD_ZONES = [
    ["Sign-up, log-in, password and e-mail change pages", "People are entering personal details"],
    ["Survey start, survey pages and survey status", "Answers must not be influenced and members must not be distracted"],
    ["Redemption steps (choose reward → confirm)", "Ads must never be confused with real rewards"],
    ["Profile questionnaires and parent/guardian forms", "Forms with personal data"],
    ["Legal pages (privacy, terms, GDPR, cookies, profiling, teen terms)", "Legal text stays clean"],
    ["Teen Panel pages", "Only Frequent Research products, never paid advertisers"],
];
