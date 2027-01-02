import mongoose from "mongoose";
import { mongooseModel } from "../utils/index.js";

// One e-mail the panel sent (member/sentMail.js). `to` is a hash of the address, never the address.
export default mongooseModel(
    "SentMail",
    {
        to: { type: String, required: true },
        subject: { type: String, default: "" },
        ok: { type: Boolean, default: true }, // the mail service took it
        at: { type: Date, required: true },
    },
    [[{ origin: 1, to: 1, at: -1 }, { name: "origin_to_at" }]]
);
