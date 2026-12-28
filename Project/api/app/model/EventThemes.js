import mongoose from "mongoose";
import { mongooseModel } from "../utils/index.js";

// The coming special days with their themes, as MADP sent them (Panel API Contract 1.18.0, admin.event_themes), one
// document per brand. Checked field by field in member/eventThemes.js before it is saved. No document = no themes.
export default mongooseModel(
    "EventThemes",
    {
        on: { type: Boolean, default: false },
        version: { type: String }, // MADP's fingerprint of this calendar
        from: { type: String },
        to: { type: String },
        events: { type: [mongoose.Schema.Types.Mixed], default: [] },
        receivedAt: { type: Date },
    },
    [[{ origin: 1 }, { unique: true, name: "origin_unique" }]]
);
