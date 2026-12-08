import mongoose from "mongoose";
import { mongooseModel } from "../utils/index.js";

// A member's rating of MyFrequentRewards from the About section of the site (routes/api/Testimonial.js): 1 to 5 stars and
// a few words. It waits ("pending") until an admin approves it from MADP (app/admin/ratings.js, contract 1.12.0); only
// approved ratings are in the public list the site shows.
export default mongooseModel(
    "Testimonial",
    {
        reviewer: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
        rate: { type: Number, min: 1, max: 5, required: true },
        message: { type: String, required: true, trim: true, maxlength: 600 },
        status: { type: String, enum: ["pending", "approved", "rejected"], default: "pending" },
        decidedAt: { type: Date },
        // "madp:<admin>" when decided from MADP
        decidedBy: { type: String, trim: true, maxlength: 120 },
        reason: { type: String, trim: true, maxlength: 500 },
    },
    [[{ origin: 1, status: 1, createdAt: -1 }], [{ origin: 1, reviewer: 1, createdAt: -1 }]],
);
