# Ad spaces

Native ad spaces on the public website and the member area, managed from admin › Ads. The full plan (formats,
page-by-page placements, pricing models, what to measure first) is the "MFR Advertising Plan" doc.

## Switches (all off by default)

| Where | Switch | Effect |
| --- | --- | --- |
| Website build | `VITE_ADS=on` | Ad spaces render; live campaigns + Frequent Research products only |
| Website build | `VITE_ADS=demo` | Same, plus the made-up DEMO advertisers (showcase / screenshots only) |
| Website build | unset | `mfr-ads` resolves to `src/ads/off.jsx`; no ad code or CSS ships |
| Member build | `NEXT_PUBLIC_ADS=live` / `demo` / unset | Live feed / DEMO creatives / nothing |
| API switches | `ads_site`, `ads_member` | Server serves campaigns for that area only when on |
| API env | `ADS_MEDIA_DIR`, `ADS_HASH_SALT` | Upload folder (persistent volume), salt for unique-view hashes |
| API env | `ADS_SERVE_DEMO=on` | Showcase servers only: lets approved DEMO campaigns be served |

## Files

- `src/ads/config.js` — settings, creatives (house + DEMO) and PLACEMENTS (one entry per space).
- `src/ads/AdSlot.jsx` — `<AdSlot id>` formats, `<AdAnchor>`, live feed, impression/click measurement.
- `src/ads/ads.css` — two looks: `.ad-sponsor` (paid, "Sponsored") and `.ad-house` (Frequent Research family).
- `../api/app/ads/slots.js` — the server's list of spaces; keep it in step with PLACEMENTS and
  `../web/src/ads/slots.js`.
- `../api/app/ads/ads.js`, `../api/app/routes/api/Ads.js` — campaigns, approval, serving, counting, reports.
- `../web/src/ads/AdsManager.jsx` — admin UI; `../web/src/ads/MemberAd.jsx` — member-area spaces.

## Formats

| Format | Use |
| --- | --- |
| `note` | One line between sections; the quietest format |
| `feature` | Image or short video + text; "What you get" expands; video plays only on tap, muted |
| `family` | Up to 4 Frequent Research products (house only) |
| `pair` | Two cards side by side |
| `infeed` | A card inside a list (blog grid, surveys list) |
| `inarticle` | A card inside a blog article |
| `rail` | Desktop side column under Share |
| `reads` | "From our partners", three text links at the end of an article |
| `presented` | "Presented by" under the FAQ search |
| `anchor` | Bottom bar, once per visit after half the page, closable |

## Rules

- Never on sign-up, log-in, password, survey, redemption, questionnaire, parent form or legal pages.
- Teen pages and teen members: `kind: 'house'` creatives with `teenSafe: true` only.
- Every space reserves its height (no layout shift). Links are https with `rel="sponsored noopener noreferrer"`.
- No third-party scripts. Unique views need analytics cookie consent and are stored only as a salted hash.
- Ads never use points, coins or "Redeem" wording, so they cannot be confused with rewards.
- Campaigns need a second admin to approve; DEMO campaigns are never served to visitors.

## Adding a space

1. Add the slot to `../api/app/ads/slots.js` (and `../web/src/ads/slots.js` for the member area).
2. Add a PLACEMENTS entry in `src/ads/config.js` with a house creative as the fallback.
3. Put `<AdSlot id="…" />` in the page between two sections, never inside a form.
