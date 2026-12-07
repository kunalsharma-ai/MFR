import mongoose from "mongoose";
import { mongooseModel } from "../utils/index.js";

// Member chat with the panel team (Messages page, Dec 2026). One conversation per member and brand: the member writes
// from the member area, the team answers from MADP over the signed admin API (admin/chat.js, capability admin.chat).
// The counters say how many messages the other side has not read yet; they are kept by member/chat.js.
export default mongooseModel(
    "ChatThread",
    {
        user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
        segment: { type: String, enum: ["consumer", "professional", "teen"], default: "consumer" },
        status: { type: String, enum: ["open", "waiting", "closed"], default: "open" },
        topic: { type: String, default: "" },
        assignedTo: { type: String, default: "" },
        messages: { type: Number, default: 0 },
        lastAt: { type: Date, default: null },
        lastFrom: { type: String, enum: ["member", "team", ""], default: "" },
        lastText: { type: String, default: "" },
        // team messages the member has not read / member messages the team has not read
        memberUnread: { type: Number, default: 0 },
        teamUnread: { type: Number, default: 0 },
        memberReadAt: { type: Date, default: null },
        teamReadAt: { type: Date, default: null },
        emailedAt: { type: Date, default: null },
    },
    [
        [{ origin: 1, user: 1 }, { unique: true }],
        [{ origin: 1, status: 1, lastAt: -1 }],
        [{ origin: 1, updatedAt: 1, _id: 1 }],
    ],
);
