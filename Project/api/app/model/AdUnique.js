import { mongooseModel } from "../utils/index.js";

// "Unique views": one row per day, ad and anonymous viewer. `h` is a one-way hash of a random browser id that is only
// sent after the visitor accepted analytics cookies; it can't be turned back into the id or linked to a member.
// Rows delete themselves after 400 days.
export default mongooseModel(
    "AdUnique",
    {
        day: { type: String, required: true },
        ad: { type: String, required: true },
        h: { type: String, required: true },
        at: { type: Date, default: Date.now },
    },
    [[{ origin: 1, day: 1, ad: 1, h: 1 }, { unique: true }], [{ at: 1 }, { expireAfterSeconds: 400 * 24 * 3600 }]],
);
