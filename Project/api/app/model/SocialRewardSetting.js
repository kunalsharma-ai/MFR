import mongoose from "mongoose";
import { mongooseModel } from "../utils/index.js";

// The Social Media Rewards section as MADP set it (Panel API Contract 1.18.0, admin.social_rewards), one document per
// brand. No document = the section is not live, with the built-in start values (member/socialRewards.js).
export default mongooseModel(
    "SocialRewardSetting",
    {
        live: { type: Boolean, default: false },
        activities: { type: [mongoose.Schema.Types.Mixed], default: undefined }, // [{ key, on: [categories], points, keepHours, perMonth }]
        accounts: { type: [mongoose.Schema.Types.Mixed], default: undefined }, // [{ platform, url }]
        tag: { type: String, trim: true },
        waitDays: { type: Number },
        teensConfirmed: { type: Boolean, default: false },
        popup: { type: mongoose.Schema.Types.Mixed }, // { on: [categories], title, message, button, laterDays, maxShown }
        reason: { type: String, trim: true, maxlength: 500 },
        updatedBy: { type: String },
        changedAt: { type: Date },
    },
    [[{ origin: 1 }, { unique: true, name: "origin_unique" }]]
);
