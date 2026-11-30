// Marks the primary profiles (Kunal, 30 Nov 2026): Basic, Educational, Professional and Financial.
// Once every primary profile of a member's category is complete, all the other profiles open together.
//
//   node scripts/profiles-primary-2026-11/set-primary.mjs            # dry run: prints what would change, changes nothing
//   node scripts/profiles-primary-2026-11/set-primary.mjs --apply    # sets isPrimary
//   options: --uri mongodb://...  (default: env "mongodb", else mongodb://db/mfr)   --origin host (default: every origin)
//
// Each primary profile is found by the first slug of its group that the category has (panels name them differently).
// Every other profile of that category gets isPrimary: false, so the flag is the one list. A category where none of
// the four exist is left alone (the About You setting or default keeps working there). Safe to run twice.
// Undo: set isPrimary false again (the console's profile editor or `db.Profile.updateMany({}, {$set:{isPrimary:false}})`).
import mongoose from "mongoose";

const args = process.argv.slice(2);
const arg = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const URI = arg("--uri", process.env.mongodb ?? "mongodb://db/mfr");
const ORIGIN = arg("--origin", null);
const APPLY = args.includes("--apply");

export const PRIMARY_GROUPS = [
    ["basic", "teen-basic"],
    ["educational", "education", "teen-education"],
    ["professional"],
    ["financial", "finance", "banking-financial-services"],
];

export function plan(profiles) {
    const byKey = new Map();
    for (const p of profiles) {
        const k = `${p.origin}|${p.category}`;
        if (!byKey.has(k)) byKey.set(k, []);
        byKey.get(k).push(p);
    }
    const out = [];
    for (const [k, list] of byKey) {
        const [origin, category] = k.split("|");
        const primary = PRIMARY_GROUPS.map((g) => g.map((s) => list.find((p) => p.slug === s)).find(Boolean)).filter(Boolean);
        if (!primary.length) { out.push({ origin, category, skipped: true, primary: [], set: [], unset: [] }); continue; }
        const ids = new Set(primary.map((p) => String(p._id)));
        out.push({
            origin, category, skipped: false,
            primary: primary.map((p) => p.slug),
            set: list.filter((p) => ids.has(String(p._id)) && p.isPrimary !== true),
            unset: list.filter((p) => !ids.has(String(p._id)) && p.isPrimary === true),
        });
    }
    return out;
}

async function main() {
    await mongoose.connect(URI);
    const col = mongoose.connection.db.collection("Profile");
    const q = { isDeleted: { $ne: true }, ...(ORIGIN ? { origin: ORIGIN } : {}) };
    const profiles = await col.find(q).project({ slug: 1, category: 1, origin: 1, isPrimary: 1 }).toArray();
    const steps = plan(profiles);
    for (const s of steps) {
        if (s.skipped) { console.log(`${s.origin} / ${s.category}: none of the four primary profiles, left alone`); continue; }
        console.log(`${s.origin} / ${s.category}: primary = ${s.primary.join(", ")}  (set ${s.set.length}, unset ${s.unset.length})`);
        if (!APPLY) continue;
        if (s.set.length) await col.updateMany({ _id: { $in: s.set.map((p) => p._id) } }, { $set: { isPrimary: true } });
        if (s.unset.length) await col.updateMany({ _id: { $in: s.unset.map((p) => p._id) } }, { $set: { isPrimary: false } });
    }
    console.log(APPLY ? "Applied." : "Dry run: nothing changed. Run again with --apply.");
    await mongoose.disconnect();
}

if (import.meta.url === `file://${process.argv[1]}`) main().catch((e) => { console.error(e); process.exit(1); });
