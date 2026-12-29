// SampConnect's notifications in this browser while the dashboard is closed. The browser asks the member once; SampConnect
// sends them, and the worker (served by this site's own API) shows them. The same file is used by the T2O, MFR and MHO sites.
// `site.push(body)` is POST /api/v1/me/connect/push.
const HOME = "/api/v1/connect-push/";
const able = () => typeof window !== "undefined" && window.isSecureContext && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
let port = null; // the signed-in member's site, for keeping and for signing out
let server = null; // what the server said about it: { available, key }

const bytes = (key) => Uint8Array.from(atob(key.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
const own = async () => (await navigator.serviceWorker.getRegistrations()).find((r) => new URL(r.scope).pathname === HOME) || null;
const mine = async () => (await (await own())?.pushManager.getSubscription()) || null;
function browser() {
  const ua = navigator.userAgent;
  const name = /Edg\//.test(ua) ? "Edge" : /OPR\//.test(ua) ? "Opera" : /Firefox\//.test(ua) ? "Firefox" : /Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : "Browser";
  const on = /Android/.test(ua) ? "Android" : /iPhone|iPad/.test(ua) ? "iPhone" : /Windows/.test(ua) ? "Windows" : /Mac OS/.test(ua) ? "Mac" : /Linux/.test(ua) ? "Linux" : "";
  return on ? `${name} on ${on}` : name;
}

/** "none": this browser or SampConnect can't; "blocked": the member said no to the browser; "off" or "on". */
export async function pushState() {
  if (!able() || !port) return "none";
  if (Notification.permission === "denied") return "blocked";
  try {
    server = server || (await port.push({ action: "key" }));
    if (!server.available) { server = null; return "none"; }
    return Notification.permission === "granted" && (await mine()) ? "on" : "off";
  } catch {
    return "none";
  }
}

/** Only from a click: the browser asks the member first. */
export async function pushOn() {
  if (!able() || !port) return "none";
  const allowed = await Notification.requestPermission();
  if (allowed !== "granted") return allowed === "denied" ? "blocked" : "off";
  let made = null;
  try {
    server = await port.push({ action: "key" });
    if (!server.available || !server.key) { server = null; return "none"; }
    await navigator.serviceWorker.register(`${HOME}sw.js`, { scope: HOME });
    const reg = await own();
    for (let i = 0; i < 50 && !reg.active; i++) await new Promise((r) => setTimeout(r, 100));
    await (await reg.pushManager.getSubscription())?.unsubscribe(); // an old one may be for another key or member
    made = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(server.key) });
    const { endpoint, keys } = made.toJSON();
    if ((await port.push({ action: "start", browser: browser(), subscription: { endpoint, keys } })).on) return "on";
  } catch { /* said as it is: off */ }
  await made?.unsubscribe().catch(() => {});
  return "off";
}

export async function pushOff() {
  if (!able()) return "none";
  const sub = await mine().catch(() => null);
  if (sub) {
    // the browser forgets it first: from here on nothing arrives, whatever the server answers
    await sub.unsubscribe().catch(() => {});
    await port?.push({ action: "stop", endpoint: sub.endpoint }).catch(() => {});
  }
  return pushState();
}

/** Once a visit: SampConnect hears that this browser is still used. A browser taken off the member's list, or of somebody else, stops. */
async function keep() {
  if (!able() || Notification.permission !== "granted") return;
  const sub = await mine();
  if (!sub) return;
  const { endpoint, keys } = sub.toJSON();
  const r = await port.push({ action: "keep", browser: browser(), subscription: { endpoint, keys } });
  if (r.available && !r.on) await sub.unsubscribe();
}

/** The dashboard is open for this member. Returns what stops listening. `news`: something came. `open(link)`: a notification was clicked. */
export function pushListen(site, { news, open }) {
  port = site;
  server = null;
  keep().catch(() => {});
  if (!able()) return () => {};
  const hear = (e) => {
    if (e.data?.type === "sampconnect:news") news();
    else if (e.data?.type === "sampconnect:open") open(typeof e.data.link === "string" ? e.data.link : "");
    else return;
    e.ports[0]?.postMessage(true); // the worker waits for a dashboard to say so
  };
  navigator.serviceWorker.addEventListener("message", hear);
  navigator.serviceWorker.startMessages?.();
  return () => navigator.serviceWorker.removeEventListener("message", hear);
}

/** When the browser last showed something itself, so that the dashboard does not say it again. */
export async function pushTold() {
  if (typeof caches === "undefined") return "";
  try { return (await (await (await caches.open("sampconnect")).match(`${HOME}told`))?.text()) || ""; } catch { return ""; }
}

/** Before signing out: this browser gets nothing more for this member. Never holds the signing out up for long. */
export async function leaveConnect() {
  if (!port || !able()) return;
  await Promise.race([pushOff().catch(() => {}), new Promise((r) => setTimeout(r, 2500))]);
  port = null;
}
