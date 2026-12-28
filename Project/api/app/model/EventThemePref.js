import { mongooseModel } from "../utils/index.js";

// Which special-day themes a member wants to see (member/eventThemes.js). No document = all of them.
export default mongooseModel(
    "EventThemePref",
    {
        user: { type: String, required: true },
        mode: { type: String, enum: ["all", "essential", "off"], default: "all" }, // essential = no religious or cultural days
        hidden: { type: [String], default: [] }, // single events switched off
    },
    [[{ origin: 1, user: 1 }, { unique: true, name: "origin_user" }]]
);
