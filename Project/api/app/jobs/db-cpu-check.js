// What is keeping MongoDB busy, read from inside the API container (mongosh is not installed there).
//   node app/jobs/db-cpu-check.js                     10 s sample: busiest collections, scan rate, slow running queries,
//                                                     and indexes the code declares that the database does not have yet
//   node app/jobs/db-cpu-check.js --seconds=30        a longer sample
//   node app/jobs/db-cpu-check.js --profile=60        also records every query slower than 50 ms for 60 s (MongoDB's own
//                                                     profiler, switched back to how it was afterwards) and lists them
//                                                     grouped by collection and query shape, the slowest total first
//   node app/jobs/db-cpu-check.js --profile=60 --slowms=20   the same, with a lower limit than 50 ms
//   node app/jobs/db-cpu-check.js --create-indexes    builds the declared indexes that are missing (adds only, drops nothing)
//   node app/jobs/db-cpu-check.js --kill-slow=30      stops reads (find, distinct, aggregate, count) on this database that
//                                                     have run longer than 30 s. Never writes or index builds.
//
// Uses the API's own database (process.env.mongodb). It reads statistics only, except --profile (switches the profiler on
// for the time given) and --create-indexes. Why (4 Dec 2026): the live database CPU was spiking; this shows which
// collection and which query shape is doing it, and whether "COLLSCAN" (no index) is involved.
import mongoose from "mongoose";

mongoose.set("autoIndex", false); // reading the models must not start index builds; --create-indexes does that on purpose
mongoose.set("autoCreate", false); // nor create empty collections
const Models = await import("../model/index.js");

const arg = (name, dflt) => {
    const a = process.argv.find((x) => x.startsWith(`--${name}=`));
    return a ? a.slice(name.length + 3) : process.argv.includes(`--${name}`) ? true : dflt;
};
const seconds = Math.max(3, Number(arg("seconds", 10)) || 10);
const profileFor = Number(arg("profile", 0)) || 0;
const createIndexes = arg("create-indexes", false) === true;
const killAfter = Number(arg("kill-slow", 0)) || 0;
const READS = new Set(["find", "distinct", "aggregate", "count", "getMore"]);
const slowArg = Number(arg("slowms", 50));
const SLOW_MS = Number.isFinite(slowArg) && slowArg >= 0 ? slowArg : 50;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const short = (v, n = 220) => { const s = JSON.stringify(v); return s && s.length > n ? `${s.slice(0, n)}…` : s; };
// the shape of a filter: field names with the operators, values left out (so the same query from many members groups)
const shape = (v) => {
    if (Array.isArray(v)) return v.length ? [shape(v[0])] : [];
    if (v && typeof v === "object" && !(v instanceof Date) && v.constructor?.name !== "ObjectId") {
        return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, k.startsWith("$") || (x && typeof x === "object") ? shape(x) : 1]));
    }
    return 1;
};
const sig = (key) => JSON.stringify(Object.entries(key || {}).map(([k, v]) => [k, Number(v) || String(v)]));

async function serverSample(admin) {
    const s = await admin.command({ serverStatus: 1 });
    let top = null;
    try { top = (await admin.command({ top: 1 })).totals; } catch { /* needs admin rights */ }
    return {
        at: Date.now(),
        op: { ...s.opcounters },
        scanned: s.metrics?.queryExecutor?.scanned ?? 0, // index keys read
        scannedObjects: s.metrics?.queryExecutor?.scannedObjects ?? 0, // documents read
        returned: s.metrics?.document?.returned ?? 0,
        collscans: s.metrics?.queryExecutor?.collectionScans?.total ?? null,
        top,
    };
}

async function missingIndexes(db) {
    const out = [];
    const seen = new Set();
    const exist = new Set((await db.listCollections({}, { nameOnly: true }).toArray()).map((c) => c.name));
    for (const Model of Object.values(Models)) {
        if (!Model?.schema || !Model?.collection) continue;
        const coll = Model.collection.collectionName;
        if (seen.has(coll)) continue;
        seen.add(coll);
        if (!exist.has(coll)) continue; // no such collection here yet (nothing to read, nothing to scan)
        const have = await db.collection(coll).indexes().catch(() => []);
        const live = new Set(have.map((i) => sig(i.key)));
        for (const [key, opts] of Model.schema.indexes()) if (!live.has(sig(key))) out.push({ collection: coll, key, unique: Boolean(opts?.unique), Model });
    }
    return out;
}

async function main() {
    await mongoose.connect(process.env.mongodb ?? "mongodb://db/mfr", { autoIndex: false, autoCreate: false });
    const db = mongoose.connection.db;
    const admin = db.admin();
    const report = { at: new Date().toISOString(), database: db.databaseName };

    // 1. what runs right now, longest first
    const cur = await admin.command({ currentOp: 1, active: true, secs_running: { $gte: 0 } }).catch((e) => ({ inprog: [], error: e.message }));
    report.runningNow = (cur.inprog || [])
        .filter((o) => o.ns && !o.ns.startsWith("admin.") && !o.ns.startsWith("local.") && o.op !== "none")
        .sort((a, b) => (b.microsecs_running || 0) - (a.microsecs_running || 0))
        .slice(0, 15)
        .map((o) => ({ ns: o.ns, op: o.op, ms: Math.round((o.microsecs_running || 0) / 1000), plan: o.planSummary, client: o.clientMetadata?.driver?.name, command: short(o.command) }));

    // stuck reads: stop them (only reads on this database, only past the limit given)
    if (killAfter > 0) {
        report.killed = [];
        for (const o of cur.inprog || []) {
            const name = Object.keys(o.command || {})[0];
            const read = o.op === "query" || o.op === "getmore" || (o.op === "command" && READS.has(name));
            if (!read || !String(o.ns || "").startsWith(`${db.databaseName}.`) || (o.microsecs_running || 0) < killAfter * 1e6) continue;
            try { await admin.command({ killOp: 1, op: o.opid }); report.killed.push({ opid: o.opid, ns: o.ns, command: name, ms: Math.round(o.microsecs_running / 1000) }); }
            catch (e) { report.killed.push({ opid: o.opid, ns: o.ns, error: e.message }); }
        }
    }

    // 2. a sample: which collections took the time, how many documents were read per document returned
    const a = await serverSample(admin);
    await sleep(seconds * 1000);
    const b = await serverSample(admin);
    const secs = (b.at - a.at) / 1000;
    const rate = (k) => Math.round((b[k] - a[k]) / secs);
    report.sample = {
        seconds: secs,
        opsPerSecond: Object.fromEntries(Object.keys(b.op).map((k) => [k, Math.round((b.op[k] - a.op[k]) / secs)])),
        documentsReadPerSecond: rate("scannedObjects"),
        indexKeysReadPerSecond: rate("scanned"),
        documentsReturnedPerSecond: rate("returned"),
        collectionScansPerSecond: b.collscans === null ? "n/a (MongoDB < 6)" : rate("collscans"),
        hint: "documentsRead far above documentsReturned, or collectionScans above 0, means queries without a fitting index",
    };
    if (a.top && b.top) {
        report.sample.busiestCollections = Object.keys(b.top)
            .filter((ns) => ns.startsWith(`${db.databaseName}.`) && a.top[ns])
            .map((ns) => ({
                collection: ns.slice(db.databaseName.length + 1),
                msBusy: Math.round(((b.top[ns].total?.time || 0) - (a.top[ns].total?.time || 0)) / 1000),
                calls: (b.top[ns].total?.count || 0) - (a.top[ns].total?.count || 0),
            }))
            .filter((x) => x.calls > 0)
            .sort((x, y) => y.msBusy - x.msBusy)
            .slice(0, 12);
    }

    // 3. indexes the code declares that this database does not have (they are built when the API starts with autoIndex)
    const missing = await missingIndexes(db);
    report.missingIndexes = missing.map(({ collection, key, unique }) => `${collection} ${JSON.stringify(key)}${unique ? " unique" : ""}`);
    if (createIndexes && missing.length) {
        report.created = [];
        for (const m of missing) {
            const [key, opts] = m.Model.schema.indexes().find(([k]) => sig(k) === sig(m.key));
            try { await db.collection(m.collection).createIndex(key, { ...opts, background: true }); report.created.push({ collection: m.collection, key }); }
            catch (e) { report.created.push({ collection: m.collection, key, error: e.message }); }
        }
    }

    // 4. optional: the profiler, grouped by query shape
    if (profileFor > 0) {
        const before = await db.command({ profile: -1 });
        const from = new Date();
        await db.command({ profile: 1, slowms: SLOW_MS });
        try { await sleep(profileFor * 1000); } finally { await db.command({ profile: before.was ?? 0, slowms: before.slowms ?? 100 }); }
        const rows = await db.collection("system.profile").find({ ts: { $gte: from } }).toArray();
        const groups = new Map();
        for (const r of rows) {
            const c = r.command || {};
            const filter = c.filter ?? c.q ?? c.query ?? (Array.isArray(c.pipeline) ? c.pipeline.map((st) => Object.keys(st)[0]) : c.updates?.[0]?.q ?? c.deletes?.[0]?.q ?? null);
            const key = `${r.ns}|${r.op}|${r.planSummary || ""}|${JSON.stringify(shape(filter))}`;
            const g = groups.get(key) || { ns: r.ns, op: r.op, plan: r.planSummary, shape: short(shape(filter), 300), count: 0, totalMs: 0, maxMs: 0, maxDocsExamined: 0, maxReturned: 0 };
            g.count += 1; g.totalMs += r.millis || 0; g.maxMs = Math.max(g.maxMs, r.millis || 0);
            g.maxDocsExamined = Math.max(g.maxDocsExamined, r.docsExamined || 0); g.maxReturned = Math.max(g.maxReturned, r.nreturned || 0);
            groups.set(key, g);
        }
        report.slowQueries = { seconds: profileFor, slowerThanMs: SLOW_MS, total: rows.length, byShape: [...groups.values()].sort((x, y) => y.totalMs - x.totalMs).slice(0, 25) };
    }
    console.log(JSON.stringify(report, null, 2));
}

try { await main(); } catch (e) { console.error("db-cpu-check failed:", e.message); process.exitCode = 1; }
finally { await mongoose.disconnect().catch(() => {}); process.exit(process.exitCode || 0); }
