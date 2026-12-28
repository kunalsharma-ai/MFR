import { mongooseModel } from "../utils/index.js";

// The "please finish your profile" pop-up as MADP set it (Panel API Contract 1.16.0, admin.profile_prompt), one document
// per brand. No document = off for every segment, with the built-in words (member/profilePrompt.js).
export default mongooseModel(
    "ProfilePromptSetting",
    {
        on: { type: [String], default: [] }, // the member categories it is switched on for
        title: { type: String, trim: true },
        message: { type: String, trim: true },
        button: { type: String, trim: true },
        gapDays: { type: Number },
        laterDays: { type: Number },
        reason: { type: String, trim: true, maxlength: 500 },
        updatedBy: { type: String },
        changedAt: { type: Date },
    },
    [[{ origin: 1 }, { unique: true, name: "origin_unique" }]]
);
