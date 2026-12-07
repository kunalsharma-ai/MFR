// Drops unique indexes the MFR code does not declare, on the database the API itself uses (process.env.mongodb).
//   node app/jobs/drop-stray-unique-indexes.js --dry-run          lists what it would drop, changes nothing
//   node app/jobs/drop-stray-unique-indexes.js                    drops them
//   node app/jobs/drop-stray-unique-indexes.js --only=Reward      one collection only (comma separated for more)
//
// Why (3 Dec 2026): the live Reward collection carried a unique index { user: 1, "reference.id": 1 } that no MFR model
// declares. Profile rewards have no reference, so after a member's first reward every profile payment was refused as a
// duplicate: points were never credited. A unique index the schema does not declare can only refuse writes the code
// expects to succeed, so it goes. Non-unique indexes are left alone (they cannot refuse a write), and so is _id.
// Run it again any time: it only drops what is still there. No rows are changed.
import mongoose from "mongoose";
import * as Models from "../model/index.js";

const dryRun = process.argv.includes("--dry-run");
const only = (process.argv.find((a) => a.startsWith("--only=")) || "").slice(7).split(",");

// keys compared field by field, in order ({ user: 1, key: 1 } is not { key: 1, user: 1 })
const sig = (key) => JSON.stringify(Object.entries(key || {}).map(([k, v]) => [k, Number(v) || String(v)]));

export async function strayUniqueIndexes(Model) {
    const declared = new Set(Model.schema.indexes().filter(([, o]) => o?.unique).map(([k]) => sig(k)));
    const live = await Model.collection.indexes().catch(() => []); // no collection yet: nothing to drop
    return live.filter((i) => i.unique && i.name !== "_id_" && !declared.has(sig(i.key)));
}

export async function run({ dryRun: dry = false, only = [] } = {}) {
    const names = only.map((s) => String(s).trim().toLowerCase()).filter(Boolean);
    const report = [];
    const seen = new Set();
    for (const Model of Object.values(Models)) {
        if (!Model?.schema || !Model?.collection) continue;
        const coll = Model.collection.collectionName;
        if (seen.has(coll)) continue;
        seen.add(coll);
        if (names.length && !names.includes(coll.toLowerCase()) && !names.includes(String(Model.modelName).toLowerCase())) continue;
        for (const i of await strayUniqueIndexes(Model)) {
            if (!dry) await Model.collection.dropIndex(i.name);
            report.push({ collection: coll, index: i.name, key: i.key, dropped: !dry });
        }
    }
    return report;
}

if (import.meta.url === `file://${process.argv[1]}`) {
    await mongoose.connect(process.env.mongodb ?? "mongodb://db/mfr");
    try {
        const report = await run({ dryRun, only });
        console.log(JSON.stringify({ at: new Date().toISOString(), database: mongoose.connection.name, dryRun, found: report.length, indexes: report }, null, 2));
    } finally {
        await mongoose.disconnect();
        process.exit(0); // the shared utils keep timers open, so exit once the work is done
    }
}
