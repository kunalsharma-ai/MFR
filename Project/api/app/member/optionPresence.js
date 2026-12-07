// Which option questions have at least one live option (switched on, not deleted) in this brand's question bank.
// The profile completion count needs it (issue #160: an option question with no options is never shown, so it does not
// count).
//
// Live database (4 Dec 2026, MongoDB CPU at 100 %): this was one Option.distinct("question", { question: { $in: [every
// question of the segment's profiles] } }). distinct reads every option of every one of those questions, and some carry
// thousands (cities, postcodes...), so each call read the option bank in full: 80-120 s each, a dozen at a time, on every
// signed-in page. It is now one "is there any live option" lookup per question (stops at the first one, on the
// { question, origin } index), remembered for a few minutes, and forgotten at once when an option is saved here
// (model/Option.js hooks). An import run from outside the API shows within CACHE_MS.
import { Option } from "../model/index.js";
import { epoch } from "../utils/cacheEpoch.js";

const CACHE_MS = 5 * 60 * 1000;
const PARALLEL = 16;
const MAX_MS = 5000; // one lookup never holds the database longer than this
const cache = new Map(); // origin -> { epoch, names: Map(name -> { at, has }) }
const inflight = new Map(); // `${origin}\n${name}` -> Promise<boolean>

async function hasLiveOption(origin, name) {
    const k = `${origin}\n${name}`;
    if (inflight.has(k)) return inflight.get(k);
    const p = Option.exists({ question: name, origin, isDeleted: { $ne: true }, isActive: { $ne: false } })
        .maxTimeMS(MAX_MS)
        .then((r) => Boolean(r))
        .finally(() => inflight.delete(k));
    inflight.set(k, p);
    return p;
}

/** The names among `names` that have at least one live option in `origin`, as a Set. */
export async function namesWithOptions(origin, names) {
    const now = Date.now();
    let c = cache.get(origin);
    if (!c || c.epoch !== epoch("Option")) { c = { epoch: epoch("Option"), names: new Map() }; cache.set(origin, c); }
    const out = new Set();
    const todo = [];
    for (const n of new Set(names)) {
        const hit = c.names.get(n);
        if (hit && now - hit.at < CACHE_MS) { if (hit.has) out.add(n); } else todo.push(n);
    }
    const seenEpoch = c.epoch;
    for (let i = 0; i < todo.length; i += PARALLEL) {
        const part = todo.slice(i, i + PARALLEL);
        const found = await Promise.all(part.map((n) => hasLiveOption(origin, n)));
        part.forEach((n, j) => {
            if (found[j]) out.add(n);
            // an option saved while this ran: do not keep the answer (the next call looks again)
            if (epoch("Option") === seenEpoch) c.names.set(n, { at: now, has: found[j] });
        });
    }
    return out;
}
