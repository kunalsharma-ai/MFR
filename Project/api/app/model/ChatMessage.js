import mongoose from "mongoose";
import { mongooseModel } from "../utils/index.js";

// One message in a member's chat with the team (see ChatThread.js). `from` is member or team; team messages carry
// the agent's display name and MADP's actor id. readAt is when the other side read it. clientId makes a retried
// send land once.
export default mongooseModel(
    "ChatMessage",
    {
        thread: { type: mongoose.Schema.Types.ObjectId, ref: "ChatThread", required: true },
        user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
        from: { type: String, enum: ["member", "team"], required: true },
        text: { type: String, required: true },
        agent: { name: { type: String, default: "" }, actor: { type: String, default: "" } },
        clientId: { type: String, default: null },
        readAt: { type: Date, default: null },
    },
    [
        [{ thread: 1, createdAt: -1 }],
        [{ origin: 1, updatedAt: 1, _id: 1 }],
        [{ thread: 1, clientId: 1 }, { unique: true, partialFilterExpression: { clientId: { $type: "string" } } }],
    ],
);
