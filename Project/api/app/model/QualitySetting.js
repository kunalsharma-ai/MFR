import { mongooseModel } from "../utils/index.js";

// The numbers this panel uses for the quality score (MADP Panel API Contract 1.7.0, admin.quality_settings), one
// document per brand (origin). Set only by MADP after two MADP admins approved the change. No document = the built-in
// values in utils/qualitySettings.js, which are what this panel always used.
export default mongooseModel(
    "QualitySetting",
    {
        scale: { type: Number, required: true },
        startScore: { type: Number, required: true },
        tiers: [{ _id: false, key: { type: String, required: true }, label: { type: String, required: true }, min: { type: Number, required: true } }],
        perProfile: { type: Number, required: true },
        perSurvey: { type: Number, required: true },
        reason: { type: String, trim: true, maxlength: 500 },
        approvedBy: { type: String, trim: true },
        actor: { type: String, trim: true },
    },
    [[{ origin: 1 }, { unique: true }]],
);
