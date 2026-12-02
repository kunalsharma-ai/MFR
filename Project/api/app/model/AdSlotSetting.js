import { mongooseModel } from "../utils/index.js";

// Per-brand on/off for one ad space (slot keys from app/ads/slots.js). No row = the slot's default (on).
export default mongooseModel(
    "AdSlotSetting",
    {
        slot: { type: String, required: true },
        on: { type: Boolean, default: true },
        maxPerPage: { type: Number, default: null },
        changedBy: String,
        reason: String,
    },
    [[{ origin: 1, slot: 1 }, { unique: true }]],
);
