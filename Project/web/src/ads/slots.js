// Member-area ad spaces (keep in step with Project/api/app/ads/slots.js).
//
// SWITCH (build time): NEXT_PUBLIC_ADS
//   unset / "off"  no ads at all (default — nothing is shown and no ad request is made)
//   "demo"         the DEMO ads below, for previews and screenshots only
//   "live"         active campaigns from the ad manager (GET /api/v1/ads/serve?area=member), shown only while the
//                  brand's `ads_member` feature switch is on
// Never placed inside a survey, a form, a profile questionnaire, the parent/guardian steps or a redemption step.
// Teens only ever see Frequent Research products marked teen-safe.
export const ADS_MODE = ["demo", "live"].includes(process.env.NEXT_PUBLIC_ADS) ? process.env.NEXT_PUBLIC_ADS : "off";

export const DEMO = {
  kiteway: { kind: "sponsor", demo: true, brand: "Kiteway Wallet", mark: "K", icon: "wallet", c1: "#2F6BFF", c2: "#14C9B5", title: "See where your money goes, at a glance", body: "A simple budgeting app with goals, reminders and monthly summaries.", cta: "Try Kiteway", url: "https://example.com/kiteway" },
  kettle: { kind: "sponsor", demo: true, brand: "Kettle & Crumb", mark: "K", icon: "food", c1: "#12B76A", c2: "#E5A100", title: "Fresh groceries at your door in 30 minutes", body: "Fruit, bakery and everyday essentials from local stores.", cta: "Order now", url: "https://example.com/kettle" },
  lumora: { kind: "sponsor", demo: true, brand: "Lumora Travel", mark: "L", icon: "globe", c1: "#8B5CF6", c2: "#FF5E7E", title: "Weekend escapes, planned in minutes", body: "Hand-picked stays and trips near you.", cta: "Find a getaway", url: "https://example.com/lumora" },
  ledgerly: { kind: "sponsor", demo: true, brand: "Ledgerly", mark: "L", icon: "briefcase", c1: "#0B1E5B", c2: "#E5A100", title: "Invoices and expenses for small teams", body: "Send invoices, track expenses and close the month in one place. Try it free for 30 days.", cta: "Book a demo", url: "https://example.com/ledgerly" },
  brightpath: { kind: "sponsor", demo: true, brand: "Brightpath Academy", mark: "B", icon: "book", c1: "#0EA5A0", c2: "#2F6BFF", title: "Learn a new skill in 15 minutes a day", body: "Bite-size courses in data, design and marketing.", cta: "Start learning", url: "https://example.com/brightpath" },
  t2o: { kind: "house", brand: "Turn2Opinion", mark: "T2O", icon: "users", c1: "#1E5BFF", c2: "#22D3EE", title: "Two panels, twice the invitations", body: "Our sister community for consumers and professionals.", cta: "Visit", url: "https://www.turn2opinion.com/" },
  mho: { kind: "house", brand: "MyHealthOpinions", mark: "MHO", icon: "heart", c1: "#E5484D", c2: "#FF9F43", title: "Work in healthcare? Your view shapes better care", body: "For doctors, nurses, caregivers and patients.", cta: "Explore", url: "https://www.myhealthopinions.com/" },
  sampledge: { kind: "house", brand: "Sampledge", mark: "SPL", icon: "layers", c1: "#2F6BFF", c2: "#7B4DFF", title: "Run your own research", body: "The self-serve sample marketplace.", cta: "See Sampledge", url: "https://www.sampledge.com/" },
  fr: { kind: "house", teenSafe: true, brand: "Frequent Research", mark: "FR", icon: "globe", c1: "#0B1E5B", c2: "#FF8A00", title: "The research company behind your rewards", body: "See how brands use the answers you give.", cta: "Meet us", url: "https://www.frequentresearch.com/" },
  mfrtube: { kind: "house", teenSafe: true, brand: "MyFrequentRewards on YouTube", mark: "MFR", icon: "play", c1: "#FF3B5C", c2: "#FF8A00", title: "Short videos: survey tips from the team", body: "Quick guides on profiles, invitations and points.", cta: "Watch", url: "https://www.youtube.com/@MyFrequentRewards" },
};

// slot → format and demo ads (teens: the teen list)
export const MEMBER_SLOTS = {
  "member.dashboard": { format: "note", demo: ["kiteway"], teen: ["mfrtube"] },
  "member.surveys": { format: "infeed", demo: ["brightpath"], teen: ["fr"], after: 3 },
  "member.rewards": { format: "pair", demo: ["kettle", "lumora"], teen: ["mfrtube"] },
  "member.referrals": { format: "feature", demo: ["ledgerly"], teen: ["fr"] },
  "member.family": { format: "family", demo: ["t2o", "mho", "sampledge", "fr"], teen: ["fr", "mfrtube"] },
};
