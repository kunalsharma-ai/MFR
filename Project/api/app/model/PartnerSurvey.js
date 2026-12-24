import mongoose from "mongoose";
import { mongooseModel } from "../utils/index.js";

// Partner survey cards (MADP Panel API Contract 1.15.0, admin.partner_surveys): one survey link of one member, sent by
// MADP. Kept apart from Survey and Response, so the panel's own surveys are not touched by it. The logic is in
// app/admin/partnerSurveys.js. `link` is the member's personal link and is given out only when they start the survey.
export default mongooseModel(
    "PartnerSurvey",
    {
        user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
        // MADP's id for this card; sending the same key again changes the same card
        key: { type: String, required: true, trim: true },
        project: { type: String, required: true, trim: true },
        name: { type: String, required: true, trim: true },
        minutes: { type: Number, default: 0 },
        points: { type: Number, default: 0 },
        link: { type: String, default: "" },
        closesAt: { type: Date, default: null },
        // open, started, review (finished, points not approved yet), complete, terminate, overquota, rejected, withdrawn
        status: { type: String, required: true, default: "open" },
        startedAt: { type: Date, default: null },
        endedAt: { type: Date, default: null }
    },
    [
        [{ origin: 1, key: 1 }, { unique: true }],
        [{ user: 1, origin: 1, status: 1 }]
    ]
);
