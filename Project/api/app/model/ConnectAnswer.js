import mongoose from "mongoose";
import { mongooseModel } from "../utils/index.js";

// What one member (or a teen's parent) answered about Connect. MADP reads the dates over /api/v1/admin/connect/members.
export default mongooseModel(
    "ConnectAnswer",
    {
        user: { type: mongoose.Schema.Types.ObjectId, required: true },
        noticeAt: { type: Date }, // the notice was on the member's screen
        answeredAt: { type: Date }, // the member closed it with one of its buttons
        optedOutAt: { type: Date },
        termsVersion: { type: String, maxlength: 20 }, // the SampConnect Terms agreed to at sign-up, and when
        termsAt: { type: Date },
        askedAt: { type: Date }, // the teen's last request to the parent
        asks: { type: Number, default: 0 },
        teamAsks: { type: Number, default: 0 }, // e-mails the team sent from MADP, apart from the teen's own asks
        linkMailed: { type: Boolean }, // false: the parent came from the consent page, so no e-mail holds their link yet
        parentJoinAt: { type: Date }, // the parent chose SampConnect for themselves
        tokenHash: { type: String, select: false }, // the parent's link; the link itself is only in the e-mail
        guardianConsentAt: { type: Date },
        guardianDeclinedAt: { type: Date },
        guardianTermsVersion: { type: String, maxlength: 20 }, // the SampConnect Terms the parent agreed to for the teen
        guardianVersion: { type: String }, // the wording the parent answered
        changedAt: { type: Date },
    },
    [
        [{ origin: 1, user: 1 }, { unique: true, name: "origin_user_unique" }],
        [{ origin: 1, changedAt: 1, _id: 1 }, { name: "origin_changed" }],
    ]
);
