import mongoose from "mongoose";
import { mongooseModel } from "../utils/index.js";

// A member's "I follow MFR on <platform>" request: their handle and a screenshot (routes/api/Socials.js). MADP (or the
// panel's /admin/socials page) approves or rejects it; an approved request credits the platform's points once
// (a Reward line, key "social:<request id>"). Same shape as the MHO backend's SocialFollow model.
export default mongooseModel(
    "SocialFollow",
    {
        user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
        platform: { type: String, required: true, trim: true, lowercase: true },
        socialId: { type: String, required: true, trim: true, maxlength: 200 },
        screenshot: { type: String, trim: true, default: "" },
        status: { type: String, enum: ["pending", "approved", "rejected"], default: "pending" },
        points: { type: Number, default: 50 },
        decidedAt: { type: Date },
        // "madp:<admin id>" from MADP, "panel:<member id>" from the panel's own admin page
        decidedBy: { type: String, trim: true, maxlength: 120 },
        reason: { type: String, trim: true, maxlength: 500 },
    },
    [[{ origin: 1, user: 1, platform: 1 }], [{ origin: 1, status: 1, createdAt: -1 }]],
);
