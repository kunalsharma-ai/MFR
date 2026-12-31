/* Special-event engine c1032777a326, copied from MADP (packages/event-themes). Do not edit here: change it in MADP and run bin/export-runtime.mjs. */
/** Two choices that belong to the device and not to the member: they are kept in the browser. */
const KEYS = { still: 'evt-paused', light: 'evt-light' };
const CHANGED = 'evt-device';
const memory = {};
export const kept = {
    get(key) {
        try {
            return localStorage.getItem(key) ?? memory[key] ?? null;
        }
        catch {
            return memory[key] ?? null;
        }
    },
    set(key, value) {
        // In a private window the choice lasts until the page closes.
        memory[key] = value;
        try {
            localStorage.setItem(key, value);
        }
        catch {
            /* see above */
        }
    },
};
/** `still`: backgrounds, colours and icons stay, nothing moves. `light`: no evening colours on nights. */
export const deviceChoice = (name) => kept.get(KEYS[name]) === '1';
export function setDeviceChoice(name, on) {
    kept.set(KEYS[name], on ? '1' : '0');
    window.dispatchEvent(new Event(CHANGED));
}
export function onDeviceChoice(f) {
    window.addEventListener(CHANGED, f);
    return () => window.removeEventListener(CHANGED, f);
}
