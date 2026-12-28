import { mongooseModel } from "../utils/index.js";

// What one member did with the "earn on social media" launch pop-up (member/socialRewards.js): how often they saw it, until
// when it stays quiet after "Maybe later", and when they opened the section (after that it never comes again).
export default mongooseModel(
    "SocialRewardPrompt",
    {
        user: { type: String, required: true },
        category: { type: String, trim: true, lowercase: true },
        shown: { type: Number, default: 0 },
        later: { type: Number, default: 0 },
        lastShownAt: { type: Date },
        laterUntil: { type: Date },
        openedAt: { type: Date },
    },
    [[{ origin: 1, user: 1 }, { unique: true, name: "origin_user" }]]
);
