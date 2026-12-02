import { mongooseModel } from "../utils/index.js";

// Ad counts per day, ad, space, page and device. No member, IP or browser details are stored here.
// `ad` is the campaign id, or "cfg:<key>" for an ad written in the website's own config (demo builds).
export default mongooseModel(
    "AdStat",
    {
        day: { type: String, required: true }, // YYYY-MM-DD (UTC)
        ad: { type: String, required: true },
        slot: { type: String, required: true },
        page: { type: String, default: "" },
        device: { type: String, enum: ["desktop", "tablet", "mobile"], default: "desktop" },
        area: { type: String, enum: ["site", "member"], default: "site" },
        impressions: { type: Number, default: 0 },
        clicks: { type: Number, default: 0 },
        closes: { type: Number, default: 0 },
        plays: { type: Number, default: 0 },
        videoEnds: { type: Number, default: 0 },
        expands: { type: Number, default: 0 },
    },
    [[{ origin: 1, day: 1, ad: 1, slot: 1, page: 1, device: 1, area: 1 }, { unique: true }], [{ origin: 1, ad: 1, day: 1 }]],
);
