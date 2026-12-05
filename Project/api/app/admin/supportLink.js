// The help desk link (MADP Panel API Contract 1.8.0, admin.support.link). MADP tells this panel, over the same admin
// token it uses for every other admin route, where its Ticket API is, which panel code to sign as and the key to sign
// with. The member help desk (member/helpdesk.js) then uses that, so the server needs no MADP_SUPPORT_* environment
// values. MADP checks the link on its own every few minutes and sends it again when anything differs.
import { SupportLink } from "../model/index.js";
import { AdminError } from "./http.js";
import { config as envConfig, forget } from "../member/helpdesk.js";

const CODE = /^[a-z][a-z0-9_]{1,15}$/;
const KEY = /^[A-Za-z0-9_-]{32,128}$/;

/** MADP's address: scheme and host only. https, or http to a local or internal name (no dot), e.g. http://madp-api. */
export function madpUrl(v) {
    let u;
    try {
        u = new URL(String(v || "").trim());
    } catch {
        throw new AdminError("invalid", "madp_url must be an address like https://madp.example.com");
    }
    const internal = u.hostname === "localhost" || u.hostname === "127.0.0.1" || !u.hostname.includes(".");
    if (u.protocol !== "https:" && !(u.protocol === "http:" && internal)) throw new AdminError("invalid", "madp_url must use https");
    if (u.username || u.password || (u.pathname !== "/" && u.pathname !== "") || u.search || u.hash)
        throw new AdminError("invalid", "madp_url is the address only, with no path");
    return u.origin;
}

function answer(doc, env = process.env) {
    if (doc) return { linked: true, source: "madp", madp_url: doc.madpUrl, panel_code: doc.panelCode, key_last4: String(doc.key || "").slice(-4) || null, linked_at: doc.updatedAt || doc.createdAt || null };
    const e = envConfig(env);
    if (e.enabled) return { linked: true, source: "env", madp_url: e.url, panel_code: e.panel, key_last4: e.key.slice(-4), linked_at: null };
    return { linked: false, source: null, madp_url: null, panel_code: null, key_last4: null, linked_at: null };
}

export async function get(origin) {
    return answer(await SupportLink.findOne({ origin }).select("+key").lean());
}

export async function put(origin, body, actor) {
    const url = madpUrl(body.madp_url);
    const panel = String(body.panel_code || "").trim().toLowerCase();
    if (!CODE.test(panel)) throw new AdminError("invalid", "panel_code is the panel's code in MADP, e.g. t2o");
    const key = String(body.key || "").trim();
    if (!KEY.test(key)) throw new AdminError("invalid", "key must be 32 to 128 letters or digits");
    await SupportLink.updateOne(
        { origin },
        { $set: { madpUrl: url, panelCode: panel, key, actor: String(actor || "").slice(0, 64) }, $setOnInsert: { origin } },
        { upsert: true },
    );
    forget(origin);
    return get(origin);
}
