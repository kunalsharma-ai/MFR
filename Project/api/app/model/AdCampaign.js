import mongoose from "mongoose";
import { mongooseModel } from "../utils/index.js";

// One ad (a campaign) in the ad manager. kind 'sponsor' = a paying advertiser, 'house' = a Frequent Research product.
// The text is plain text (never HTML); links must be https. `placements` says where it may appear (slot keys from
// app/ads/slots.js). See app/ads/ads.js for the life cycle:
//   draft → pending (sent for approval) → scheduled | active (approved by a second admin) → paused ⇄ active → expired
//   pending → rejected → draft (edited again)
const placement = new mongoose.Schema({
    slot: { type: String, required: true },
    priority: { type: Number, default: 5, min: 1, max: 10 },
    devices: { desktop: { type: Boolean, default: true }, tablet: { type: Boolean, default: true }, mobile: { type: Boolean, default: true } },
    perVisit: { type: Number, default: 0, min: 0, max: 20 }, // 0 = no cap; otherwise most views of this ad per visit
}, { _id: false });
const step = new mongoose.Schema({ at: Date, by: String, from: String, to: String, note: String }, { _id: false });

export default mongooseModel(
    "AdCampaign",
    {
        name: { type: String, required: true, trim: true },
        advertiser: { type: String, required: true, trim: true },
        kind: { type: String, enum: ["sponsor", "house"], required: true },
        category: { type: String, default: "general", trim: true },
        format: { type: String, default: "auto", trim: true },
        title: { type: String, required: true, trim: true },
        body: { type: String, default: "", trim: true },
        cta: { type: String, default: "Learn more", trim: true },
        url: { type: String, required: true, trim: true },
        image: { type: String, default: "" },
        video: { type: String, default: "" },
        videoSecs: { type: Number, default: 0 },
        mark: { type: String, default: "" },
        icon: { type: String, default: "sparkle" },
        art: { type: String, default: "orbit" },
        c1: { type: String, default: "#2F6BFF" },
        c2: { type: String, default: "#14C9B5" },
        points: { type: [String], default: [] },
        teenSafe: { type: Boolean, default: false },
        demo: { type: Boolean, default: false },
        status: { type: String, enum: ["draft", "pending", "scheduled", "active", "paused", "expired", "rejected"], default: "draft" },
        startAt: { type: Date, default: null },
        endAt: { type: Date, default: null },
        placements: { type: [placement], default: [] },
        submittedBy: String,
        approvedBy: String,
        rejectedReason: String,
        history: { type: [step], default: [] },
        createdBy: String,
    },
    [[{ origin: 1, status: 1, startAt: 1, endAt: 1 }], [{ origin: 1, "placements.slot": 1 }]],
);
