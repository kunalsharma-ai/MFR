// The service worker behind SampConnect's notifications in the member's browser while the dashboard is closed or out of
// sight. SampConnect sends them; this only shows them. It is served from the panel's own address (routes/index.js) and has
// a scope of its own, so it never touches the pages or another worker of the site. It keeps one thing: when it last told
// the member something, so that the dashboard does not say it again.
// The same file is used by the T2O, MFR and MHO backends.
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { ConnectSetting } from "../model/index.js";
import { BRAND } from "./connectPanel.js";

const ICON = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "sampconnect.png"));
export const HOME = "/api/v1/connect-push/";

/* global self, caches, MessageChannel, Response, URL */
function worker(PAGE, SAMPCONNECT, HERE) {
    const LINK = /^\/app\?[\w=&%.:-]{0,600}$/;
    const windows = () => self.clients.matchAll({ type: "window", includeUncontrolled: true });
    /** The first of these windows that is a signed-in dashboard and takes the message. A window's address can be an old one. */
    const tell = (open, message) => Promise.all(open.map((c) => new Promise((done) => {
        const ch = new MessageChannel();
        ch.port1.onmessage = () => done(c);
        c.postMessage(message, [ch.port2]);
        setTimeout(() => done(null), 900);
    }))).then((all) => all.find(Boolean) || null);
    self.addEventListener("install", () => self.skipWaiting());
    self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

    self.addEventListener("push", (event) => {
        let p = {};
        try { p = event.data.json(); } catch { /* shown without words of its own */ }
        event.waitUntil((async () => {
            // a dashboard in sight asks at once and shows its own card, with the member's own sound
            if (await tell((await windows()).filter((c) => c.visibilityState === "visible"), { type: "sampconnect:news" })) return;
            const text = (v, max) => (typeof v === "string" ? v.slice(0, max) : "");
            let icon = `${HERE}icon.png`;
            if (SAMPCONNECT && typeof p.icon === "string" && p.icon) {
                try {
                    const u = new URL(p.icon.startsWith("/v1/") ? `/api${p.icon}` : p.icon, SAMPCONNECT);
                    if (u.origin === new URL(SAMPCONNECT).origin) icon = u.href;
                } catch { /* the logo */ }
            }
            await self.registration.showNotification(text(p.title, 120) || "SampConnect", {
                body: text(p.body, 300),
                icon,
                badge: `${HERE}icon.png`,
                tag: `sampconnect-${text(p.tag, 120) || "news"}`,
                renotify: true,
                silent: p.sound === null,
                data: { link: LINK.test(p.url) ? p.url : "" },
            });
            const at = typeof p.at === "string" ? p.at : new Date().toISOString();
            const store = await caches.open("sampconnect");
            await store.put(`${HERE}told`, new Response(at));
        })());
    });

    self.addEventListener("notificationclick", (event) => {
        event.notification.close();
        const link = event.notification.data?.link || "";
        event.waitUntil((async () => {
            const page = await tell((await windows()).slice(0, 1), { type: "sampconnect:open", link }); // the last one used
            if (page) {
                try { await page.focus(); return; } catch { /* the browser wants a new window */ }
            }
            await self.clients.openWindow(PAGE + (link ? encodeURIComponent(link) : ""));
        })());
    });
}

/** GET /api/v1/connect-push/sw.js and icon.png: files, for everybody; there is nothing of a member in them. */
export async function workerFile(req, res) {
    if (req.params.file === "icon.png")
        return res.set({ "Cache-Control": "public, max-age=86400", "Content-Type": "image/png" }).end(ICON);
    if (req.params.file !== "sw.js") return res.status(404).end();
    let from = "";
    try { from = (await ConnectSetting.findOne({ origin: req.origin }).select("url").lean())?.url || ""; } catch { /* without photos */ }
    res.set({ "Cache-Control": "no-cache", "Content-Type": "text/javascript; charset=utf-8", "Content-Security-Policy": "default-src 'self'; img-src 'self' https:" });
    return res.end(`(${worker.toString()})(${[BRAND.page, from, HOME].map((v) => JSON.stringify(v).replace(/</g, "\\u003c")).join(", ")});\n`);
}
