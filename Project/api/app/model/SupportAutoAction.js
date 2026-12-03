import mongoose from "mongoose";
import { mongooseModel } from "../utils/index.js";

// One action MADP's automated support asked this panel to carry out (admin.support.actions). The idempotency key is
// unique per brand, so a retry of the same action returns the first result and never credits or sends twice.
export default mongooseModel(
    "SupportAutoAction",
    {
        key: { type: String, required: true },
        actionCode: { type: String, required: true },
        user: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
        ref: { type: String },
        value: { type: Number },
        ticketNo: { type: String },
        reason: { type: String },
        actor: { type: String },
        state: { type: String, enum: ["running", "done"], default: "running" },
        result: { type: mongoose.Schema.Types.Mixed },
    },
    [[{ origin: 1, key: 1 }, { unique: true }], [{ origin: 1, user: 1, createdAt: -1 }]],
);
