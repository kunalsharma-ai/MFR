import mongoose from "mongoose";
import { mongooseModel } from "../utils/index.js";

export default mongooseModel(
    "Profile",
    {
        name: {
            type: String,
            required: true,
            trim: true,
            lowercase: true
        },
        slug: {
            type: String,
            required: true,
            trim: true,
            lowercase: true,
        },
        icon: {
            type: String,
        },
        pages:[],
        // Super admin console: points paid when the profile is completed (null = the default, 50) and the time it takes
        points: { type: Number, default: null, min: 0 },
        estimatedMinutes: { type: Number, default: null, min: 1 },
        // Primary profiles (Kunal, 30 Nov 2026: Basic, Educational, Professional, Financial) are done first; once every
        // primary profile of the member's category is complete, ALL the other profiles open together (member/aboutYou.js).
        isPrimary: { type: Boolean, default: false },
        // when a profile made in MADP was first switched on; null until then, missing on every other profile
        openedAt: { type: Date },
        category: {
            type: String,
            required: true,
            trim: true,
            lowercase: true
        },
    },
    [
        [
            {
                name: 1,
                category: 1,
                origin: 1
            },
            {
                unique: true
            }
        ],
        [
            {
                slug: 1,
                category: 1,
                origin: 1
            },
            {
                unique: true
            }
        ]
    ],

)