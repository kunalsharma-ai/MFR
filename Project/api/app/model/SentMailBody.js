import mongoose from "mongoose";
import { mongooseModel } from "../utils/index.js";

// What it looked like, zipped, under the same id as its SentMail. Goes by itself after 180 days; the SentMail stays.
export default mongooseModel(
    "SentMailBody",
    {
        gz: { type: Buffer, required: true },
        at: { type: Date, required: true },
    },
    [[{ at: 1 }, { name: "gone_after_180_days", expireAfterSeconds: 180 * 24 * 3600 }]]
);
