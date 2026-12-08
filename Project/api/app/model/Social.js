import { mongooseModel } from "../utils/index.js";

// MFR's own social media pages that members can follow for bonus points (admin page /admin/socials, "Edit Socials").
// Same shape as the MHO backend's Social model.
export default mongooseModel(
    "Social",
    {
        platform: { type: String, required: true, trim: true },
        url: { type: String, trim: true, default: "" },
        icon: { type: String, trim: true, default: "" },
        iconspecs: { color: { type: String, trim: true, default: "" } },
        points: { type: Number, default: 50, min: 0 },
        sortOrder: { type: Number, default: 0 },
    },
    [[{ origin: 1, platform: 1 }]],
);
