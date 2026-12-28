/* Special-event engine b0a936e2ca46, copied from MADP (packages/event-themes). Do not edit here: change it in MADP and run bin/export-runtime.mjs. */
import { daysBetween } from './day.js';
export const DEFAULT_PREFS = { mode: 'all', hidden: [] };
export function appliesTo(o, v) {
    const country = v.country?.toUpperCase();
    if (o.countries.length && !(country && o.countries.includes(country)))
        return false;
    if (country && o.except?.includes(country))
        return false;
    if (o.audiences.length && !o.audiences.includes(v.audience))
        return false;
    const prefs = v.prefs ?? DEFAULT_PREFS;
    if (prefs.mode === 'off' || prefs.hidden.includes(o.id))
        return false;
    return !(prefs.mode === 'essential' && o.cultural);
}
const WORK = ['professional', 'hcp', 'admin'];
const CARE = ['hcp', 'patient', 'caregiver'];
/** How strongly an event asks for the dashboard on a day. The highest wins; see docs/SPECIAL_EVENTS.md. */
export function score(o, day, v) {
    const lead = day < o.start;
    let n = o.level === 1
        ? lead
            ? 600 - daysBetween(day, o.start) * 10
            : 1000
        : o.level === 2
            ? lead
                ? 400
                : 700
            : o.level === 3
                ? 500
                : 200;
    if (o.countries.length)
        n += 40;
    if (o.category === 'professional' && WORK.includes(v.audience))
        n += 60;
    if (o.category === 'health' && CARE.includes(v.audience))
        n += 60;
    // A one-day event is over tomorrow; a long one can give way for a day.
    if (!lead && daysBetween(o.start, o.end) > 2)
        n -= 60;
    return n + o.boost;
}
/** The one event a dashboard shows on a day, with up to two others named beside it. */
export function pick(list, day, v) {
    const live = list
        .filter((o) => o.from <= day && day <= o.to && appliesTo(o, v))
        .map((o) => [score(o, day, v), o])
        .sort(([a, x], [b, y]) => b - a || (x.id < y.id ? -1 : 1));
    const main = live[0]?.[1];
    if (!main)
        return null;
    const lead = day < main.start;
    return {
        main,
        // On a day of mourning nothing festive stands beside it.
        also: live
            .slice(1)
            .map((l) => l[1])
            .filter((o) => o.id !== main.id && !(main.tone === 'solemn' && o.tone === 'celebration'))
            .slice(0, 2),
        phase: lead ? 'lead' : 'on',
        daysLeft: lead ? daysBetween(day, main.start) : 0,
        dayOf: lead ? 0 : daysBetween(main.start, day) + 1,
        length: daysBetween(main.start, main.end) + 1,
    };
}
