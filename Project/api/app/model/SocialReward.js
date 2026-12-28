import mongoose from "mongoose";
import { mongooseModel } from "../utils/index.js";

// One thing a member did on social media and sent in for points (member/socialRewards.js): a post, reel, video, story,
// follow, subscription or share, with a link and/or a screenshot. MADP decides it and releases the points; `txId` is
// MADP's transaction id, so the same reward can't be credited twice.
// `liveLink` and `onceKey` exist only while the row counts (not rejected): their unique indexes stop the same post, or the
// same follow, from being sent twice even when two requests arrive together.
export default mongooseModel(
    "SocialReward",
    {
        user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
        category: { type: String, trim: true, lowercase: true },
        activity: { type: String, required: true },
        platform: { type: String, required: true },
        url: { type: String, default: "" },
        linkKey: { type: String, default: "" },
        liveLink: { type: String },
        onceKey: { type: String },
        handle: { type: String, default: "" },
        handleKey: { type: String, default: "" },
        comment: { type: String, default: "" },
        screenshot: { type: String, default: "" },
        shotHash: { type: String, default: "" },
        status: { type: String, required: true, default: "submitted" },
        points: { type: Number, required: true, min: 0 },
        finalPoints: { type: Number, min: 0 },
        txId: { type: String },
        submittedAt: { type: Date, required: true },
        keepUntil: { type: Date, required: true },
        dueAt: { type: Date, required: true },
        decidedAt: { type: Date },
        decidedBy: { type: String },
        reason: { type: String, default: "" },
        creditedAt: { type: Date },
        log: { type: [{ _id: false, status: String, at: Date }], default: [] },
    },
    [
        [{ origin: 1, liveLink: 1 }, { unique: true, name: "one_live_link", partialFilterExpression: { liveLink: { $type: "string" } } }],
        [{ origin: 1, onceKey: 1 }, { unique: true, name: "once_per_account", partialFilterExpression: { onceKey: { $type: "string" } } }],
        [{ origin: 1, txId: 1 }, { unique: true, name: "one_transaction", partialFilterExpression: { txId: { $type: "string" } } }],
        [{ origin: 1, status: 1, submittedAt: -1 }],
        [{ origin: 1, user: 1, submittedAt: -1 }],
        [{ origin: 1, platform: 1, handleKey: 1 }],
    ]
);
