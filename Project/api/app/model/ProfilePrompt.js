import { mongooseModel } from "../utils/index.js";

// What one member did with the "please finish your profile" pop-up (member/profilePrompt.js): when it was last shown,
// until when it stays quiet after "Later", and when the member had answered everything. No answers are kept here.
export default mongooseModel(
    "ProfilePrompt",
    {
        user: { type: String, required: true },
        category: { type: String, trim: true, lowercase: true },
        shown: { type: Number, default: 0 },
        opened: { type: Number, default: 0 },
        later: { type: Number, default: 0 },
        firstShownAt: { type: Date },
        lastShownAt: { type: Date },
        lastOpenedAt: { type: Date },
        laterUntil: { type: Date },
        completedAt: { type: Date, default: null },
    },
    [[{ origin: 1, user: 1 }, { unique: true, name: "origin_user" }]]
);
