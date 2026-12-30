import mongoose from "mongoose";
import { mongooseModel } from "../utils/index.js";

// Connect (SampConnect in the dashboards) as MADP set it (Panel API Contract 1.21.0, admin.connect), one document per
// brand. No document = not live. The key is encrypted and never leaves the server (member/connect.js).
export default mongooseModel(
    "ConnectSetting",
    {
        live: { type: Boolean, default: false },
        url: { type: String, trim: true },
        key: { type: String, select: false },
        listing: { type: String, enum: ["join", "notice"], default: "join" },
        noticeDays: { type: Number, default: 14 },
        notice: { type: mongoose.Schema.Types.Mixed }, // { title, message }
        categories: { type: [String], default: undefined },
        access: { type: mongoose.Schema.Types.Mixed }, // who may use it (member/connect.js, accessOf); none = the categories alone
        guardianMails: { type: Boolean, default: false },
        news: { type: mongoose.Schema.Types.Mixed }, // { adultsSince, teensSince }: since when new surveys and profiles are told, null = off (member/panelNews.js)
        reason: { type: String, trim: true, maxlength: 500 },
        updatedBy: { type: String },
        changedAt: { type: Date },
    },
    [[{ origin: 1 }, { unique: true, name: "origin_unique" }]]
);
