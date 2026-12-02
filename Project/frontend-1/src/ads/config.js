// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────
// Ad spaces — ONE place to switch, place and fill every ad on the website.
//
// MASTER SWITCH (build time): ads exist only in a build made with  VITE_ADS=on  (for example
// `VITE_ADS=on npm run build`). Without it vite.config.js points `mfr-ads` at src/ads/off.jsx, so every <AdSlot>
// renders nothing and no ad code or CSS ships at all. Production builds stay ad-free until this is turned on.
//
// PER-SLOT SWITCH: set `on: false` on any entry of PLACEMENTS below to hide that one space.
// SWAP AN AD: point a placement's `creative` (or `creatives`) at another entry of CREATIVES.
// NEW AD: add an entry to CREATIVES (kind 'sponsor' = a paying advertiser, kind 'house' = a Frequent Research
// product). Keep copy short. Only creatives with `teenSafe: true` can appear on teen pages.
//
// Everything marked `demo: true` is demonstration data (made-up advertisers), not real campaigns. Demo creatives
// are shown ONLY in a build made with VITE_ADS=demo (showcase / screenshots). A VITE_ADS=on build drops them, so a
// production build can never show a made-up advertiser: the space then shows a Frequent Research product or nothing.
// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────

export const AD_SETTINGS = {
  // Small label shown on every ad, so it is always clear what is an ad (required by ad standards and by Google).
  labels: { sponsor: 'Sponsored', house: 'From the Frequent Research family' },
  // Shows a small "Demo" tag next to the label while demo creatives are used.
  showDemoTag: true,
  // UTM tags added to every ad link so advertisers can see visits from MyFrequentRewards in their analytics.
  utm: { source: 'myfrequentrewards', medium: 'native' },
  // Impression = at least half of the ad on screen for one second. Pushed to window.dataLayer (Google Tag Manager)
  // as event 'mfr_ad_impression'; clicks as 'mfr_ad_click'.
  track: true,
  // Live campaigns from the ad manager (admin › Ads). The page shows the config ads below until this answers, and
  // keeps them if it fails. Set `url: ''` to use only this file.
  live: { url: '/api/v1/ads/serve', events: '/api/v1/ads/event', site: 'mfr' },
  // The slim bottom bar: shows once per visit, after the visitor has read part of the page, and closes for the
  // rest of the visit with ×. Never on sign-up, log-in, password, legal or teen pages.
  anchor: {
    on: true,
    creative: 't2o',
    afterScroll: 0.5, // share of the page scrolled before it slides in
    exclude: ['/sign-up', '/login', '/auth', '/set-password', '/forgot-password', '/reset-password', '/privacy', '/gdpr', '/cookies', '/terms', '/profiling', '/teen-terms', '/teen', '/paid-surveys-for-teens', '/contact-us'],
  },
};

// ── Creatives (the ads themselves) ─────────────────────────────────────────────────────────────────────────────
// art: the small illustration drawn in CSS for demo ads — 'orbit' | 'stack' | 'wave' | 'grid' | 'pulse'.
// A real advertiser can instead supply `image: '/images/ads/<file>.webp'` (16:9, at least 960 px wide).
export const CREATIVES = {
  // Frequent Research family (house ads)
  t2o: {
    kind: 'house', brand: 'Turn2Opinion', mark: 'T2O', icon: 'chat', art: 'orbit', c1: '#1E5BFF', c2: '#22D3EE',
    title: 'Two panels, twice the invitations',
    body: 'Turn2Opinion is our sister community for consumers and business professionals. Same rewards, more studies.',
    cta: 'Visit Turn2Opinion', url: 'https://www.turn2opinion.com/', teenSafe: false,
  },
  mho: {
    kind: 'house', brand: 'MyHealthOpinions', mark: 'MHO', icon: 'medical', art: 'pulse', c1: '#E5484D', c2: '#FF9F43',
    title: 'Work in healthcare? Your view shapes better care',
    body: 'Doctors, nurses, caregivers and patients share their experience on MyHealthOpinions.',
    cta: 'Explore MyHealthOpinions', url: 'https://www.myhealthopinions.com/', teenSafe: false,
  },
  sampledge: {
    kind: 'house', brand: 'Sampledge', mark: 'SPL', icon: 'layers', art: 'grid', c1: '#2F6BFF', c2: '#7B4DFF',
    title: 'Running your own research? Build the sample yourself',
    body: 'Sampledge is the self-serve project and sample marketplace from Frequent Research.',
    cta: 'See Sampledge', url: 'https://www.sampledge.com/', teenSafe: false,
    points: ['Pick audiences by country, age and profile', 'Live cost and feasibility before you launch', 'Pay only for completed interviews'],
  },
  fr: {
    kind: 'house', brand: 'Frequent Research', mark: 'FR', icon: 'globe', art: 'wave', c1: '#0B1E5B', c2: '#FF8A00',
    title: 'The research company behind your rewards',
    body: 'ISO-certified market research fieldwork worldwide. See how brands use the answers you give.',
    cta: 'Meet Frequent Research', url: 'https://www.frequentresearch.com/', teenSafe: true,
    video: '/ads/demo/fr-film.mp4', videoSecs: 12,
    points: ['ISO 20252, 27001 and 9001 certified', 'Consumer, B2B and healthcare research', 'Sister panels: Turn2Opinion, MyHealthOpinions, Sampledge'],
  },
  mfrtube: {
    kind: 'house', brand: 'MyFrequentRewards on YouTube', mark: 'MFR', icon: 'youtube', art: 'stack', c1: '#FF3B5C', c2: '#FF8A00',
    title: 'Short videos: survey tips from the team',
    body: 'Quick guides on profiles, invitations and redeeming points. New videos every month.',
    cta: 'Watch on YouTube', url: 'https://www.youtube.com/@MyFrequentRewards', teenSafe: true,
  },

  // Demo advertisers (made up, to show how paid ads look)
  brightpath: {
    kind: 'sponsor', demo: true, brand: 'Brightpath Academy', mark: 'B', icon: 'book', art: 'stack', c1: '#0EA5A0', c2: '#2F6BFF',
    title: 'Learn a new skill in 15 minutes a day',
    body: 'Bite-size courses in data, design and marketing, with a certificate at the end.',
    cta: 'Start learning', url: 'https://example.com/brightpath',
    points: ['15-minute lessons on any device', 'Certificates you can share', 'First week free'],
  },
  lumora: {
    kind: 'sponsor', demo: true, brand: 'Lumora Travel', mark: 'L', icon: 'globe', art: 'wave', c1: '#8B5CF6', c2: '#FF5E7E',
    title: 'Weekend escapes, planned in minutes',
    body: 'Hand-picked stays and trips near you, with free changes up to 24 hours before.',
    cta: 'Find a getaway', url: 'https://example.com/lumora',
  },
  kettle: {
    kind: 'sponsor', demo: true, brand: 'Kettle & Crumb', mark: 'K', icon: 'basket', art: 'orbit', c1: '#12B76A', c2: '#E5A100',
    title: 'Fresh groceries at your door in 30 minutes',
    body: 'Fruit, bakery and everyday essentials from local stores.',
    cta: 'Order now', url: 'https://example.com/kettle',
  },
  kiteway: {
    kind: 'sponsor', demo: true, brand: 'Kiteway Wallet', mark: 'K', icon: 'wallet', art: 'grid', c1: '#2F6BFF', c2: '#14C9B5',
    title: 'See where your money goes, at a glance',
    body: 'A simple budgeting app with goals, reminders and monthly summaries.',
    cta: 'Try Kiteway', url: 'https://example.com/kiteway',
  },
  ledgerly: {
    kind: 'sponsor', demo: true, brand: 'Ledgerly', mark: 'L', icon: 'briefcase', art: 'grid', c1: '#0B1E5B', c2: '#E5A100',
    title: 'Invoices and expenses for small teams',
    body: 'Send invoices, track expenses and close the month in one place.',
    cta: 'Book a demo', url: 'https://example.com/ledgerly',
  },
  orbitfit: {
    kind: 'sponsor', demo: true, brand: 'Orbit Fitness', mark: 'O', icon: 'heart', art: 'pulse', c1: '#FF5E7E', c2: '#FF8A00',
    title: 'Ten-minute workouts that fit any day',
    body: 'Follow-along sessions for home, no equipment needed.',
    cta: 'Get the app', url: 'https://example.com/orbitfit',
  },
  voltly: {
    kind: 'sponsor', demo: true, brand: 'Voltly Mobile', mark: 'V', icon: 'mobile', art: 'orbit', c1: '#7C3AED', c2: '#22D3EE',
    title: 'More data, one simple plan',
    body: 'Switch in minutes and keep your number. No contract.',
    cta: 'See plans', url: 'https://example.com/voltly',
  },
};

// ── Placements (where ads appear) ─────────────────────────────────────────────────────────────────────────────
// Formats (see docs/ad-spaces.md for when to use each):
//   note       slim one-line native note between sections (the quietest format)
//   feature    native "feature card" that sits like one of the site's own content cards
//   family     row of Frequent Research products, styled like the site's partner cards
//   pair       two small partner cards side by side
//   infeed     a blog card in the blog grid, marked Sponsored
//   inarticle  a quiet card inside an article, between paragraphs
//   rail       small card that stays in view in the article side column (desktop only)
//   reads      "From our partners" row of three small text links at the end of an article
//   presented  "Presented by" line under a section heading (section sponsorship)
export const PLACEMENTS = {
  // Home
  'home.feature': { format: 'feature', creative: 'brightpath' },
  'home.note': { format: 'note', creative: 'kiteway' },
  'home.family': { format: 'family', creatives: ['t2o', 'mho', 'sampledge', 'fr'] },
  'home.video': { format: 'feature', creative: 'fr' },

  // How it works
  'how.note': { format: 'note', creative: 'mfrtube' },
  'how.feature': { format: 'feature', creative: 't2o' },

  // Rewards
  'rewards.pair': { format: 'pair', creatives: ['kettle', 'lumora'] },
  'rewards.note': { format: 'note', creative: 'kiteway' },

  // Consumers / Professionals / Teens
  'consumers.feature': { format: 'feature', creative: 'orbitfit' },
  'consumers.note': { format: 'note', creative: 't2o' },
  'pros.feature': { format: 'feature', creative: 'sampledge' },
  'pros.pair': { format: 'pair', creatives: ['ledgerly', 'mho'] },
  'teens.note': { format: 'note', creative: 'mfrtube', teen: true },

  // Trust, Who can join, About, Reviews, Connect
  'trust.note': { format: 'note', creative: 'fr' },
  'join.feature': { format: 'feature', creative: 'voltly' },
  'join.family': { format: 'family', creatives: ['t2o', 'mho', 'sampledge', 'fr'] },
  'about.note': { format: 'note', creative: 'sampledge' },
  'about.video': { format: 'feature', creative: 'fr', on: false }, // spare: same film as home, switch on if wanted
  'reviews.feature': { format: 'feature', creative: 'lumora' },
  'connect.note': { format: 'note', creative: 'brightpath' },

  // FAQ, Contact
  'faq.presented': { format: 'presented', creative: 'kiteway' },
  'faq.note': { format: 'note', creative: 'mho' },
  'contact.note': { format: 'note', creative: 'mho' },

  // Blog list: sponsored cards inside the grid (after the 3rd and 10th post) + one under the featured story
  'blog.infeed': { format: 'infeed', creatives: ['brightpath', 'kiteway'], every: [3, 10] },
  'blog.note': { format: 'note', creative: 't2o' },

  // Blog article: three quiet ads per article (Kunal, 1 Dec 2026: "2 or 3 ads in one blog, very subtle")
  'post.inarticle': { format: 'inarticle', creative: 'brightpath' },
  'post.rail': { format: 'rail', creative: 't2o' },
  'post.reads': { format: 'reads', creatives: ['kiteway', 'sampledge', 'lumora'] },

  // Not found
  '404.family': { format: 'family', creatives: ['t2o', 'mho', 'sampledge', 'fr'] },
};
