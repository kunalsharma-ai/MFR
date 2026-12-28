/* Special-event engine b0a936e2ca46, copied from MADP (packages/event-themes). Do not edit here: change it in MADP and run bin/export-runtime.mjs. */
export const MS = 86_400_000;
export const toMs = (day) => Date.parse(`${day}T00:00:00Z`);
export const toDay = (ms) => new Date(ms).toISOString().slice(0, 10);
export const addDays = (day, n) => toDay(toMs(day) + n * MS);
export const daysBetween = (a, b) => Math.round((toMs(b) - toMs(a)) / MS);
