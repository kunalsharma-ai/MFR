// Ads (see app/ads/ads.js).
//   public       GET  /api/v1/ads/serve?area=site|member&device=   which ads to show now (member area: by the
//                                                                    signed-in member's segment; teens get only
//                                                                    teen-safe Frequent Research products)
//                POST /api/v1/ads/event   {area?, vid?, events:[{type, slot, page, device, campaign|creative}]}
//                GET  /api/v1/ads/media/:file                     images / videos uploaded in the ad manager
//   signed-in admin (member portal's admin "Ads" page)
//                GET    /admin/campaigns            POST /admin/campaigns       POST /admin/campaigns/demo
//                GET    /admin/campaigns/:id        PUT  /admin/campaigns/:id   DELETE /admin/campaigns/:id
//                POST   /admin/campaigns/:id/:action   (submit|approve|reject|pause|resume|end|redraft|duplicate)
//                GET    /admin/slots                PUT  /admin/slots/:slot {on, reason}
//                GET    /admin/analytics?from=&to=&area=          GET /admin/export.csv?from=&to=
//                POST   /admin/upload   (multipart field "file": webp/png/jpeg ≤ 2 MB, mp4 ≤ 8 MB)
import express from "express";
import crypto from "node:crypto";
import path from "node:path";
import { mkdir, writeFile, readFile } from "node:fs/promises";
import * as Ads from "../../ads/ads.js";
import { handle } from "../../admin/http.js";
import { AdminError } from "../../admin/http.js";
import { optionalMember, requireAdmin } from "../../utils/access.js";
import { clientIp } from "../../utils/security.js";
import { memberType } from "../../engagement/http.js";

export const MEDIA_DIR = () => process.env.ADS_MEDIA_DIR || path.resolve("ads-media");
const TYPES = { webp: "image/webp", png: "image/png", jpg: "image/jpeg", mp4: "video/mp4" };
// the file's own first bytes decide its type (the name and the browser's claim are ignored)
function sniff(buf) {
    if (buf.length > 12 && buf.slice(0, 4).toString("ascii") === "RIFF" && buf.slice(8, 12).toString("ascii") === "WEBP") return "webp";
    if (buf.length > 8 && buf.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "png";
    if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "jpg";
    if (buf.length > 12 && buf.slice(4, 8).toString("ascii") === "ftyp") return "mp4";
    return null;
}
const actor = (req) => String(req.user?._id || "");

const router = express.Router();
router
    .get("/serve", optionalMember, handle(async (req) => {
        const area = req.query.area === "member" ? "member" : "site";
        const segment = area === "member" && req.user ? memberType(req.user) : null;
        if (area === "member" && !req.user) return { enabled: false, placements: {} };
        return Ads.serve(req.origin, { area, segment, device: String(req.query.device || "") || null });
    }))
    .post("/event", handle(async (req) => Ads.record(req.origin, req.body || {}, { ip: clientIp(req) })))
    .get("/media/:file", async (req, res) => {
        const m = /^([a-f0-9]{32})\.(webp|png|jpg|mp4)$/.exec(req.params.file || "");
        if (!m) return res.status(404).end();
        try {
            const buf = await readFile(path.join(MEDIA_DIR(), m[0]));
            res.set({ "Content-Type": TYPES[m[2]], "Cache-Control": "public, max-age=31536000, immutable", "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "default-src 'none'" });
            return res.end(buf);
        } catch { return res.status(404).end(); }
    })

    .get("/admin/campaigns", requireAdmin, handle((req) => Ads.list(req.origin, req.query)))
    .post("/admin/campaigns", requireAdmin, handle((req) => Ads.create(req.origin, req.body || {}, actor(req))))
    .post("/admin/campaigns/demo", requireAdmin, handle((req) => Ads.seedDemo(req.origin, actor(req))))
    .get("/admin/campaigns/:id", requireAdmin, handle((req) => Ads.get(req.origin, req.params.id)))
    .put("/admin/campaigns/:id", requireAdmin, handle((req) => Ads.update(req.origin, req.params.id, req.body || {}, actor(req))))
    .delete("/admin/campaigns/:id", requireAdmin, handle((req) => Ads.remove(req.origin, req.params.id, actor(req))))
    .post("/admin/campaigns/:id/:action", requireAdmin, handle((req) => (req.params.action === "duplicate"
        ? Ads.duplicate(req.origin, req.params.id, actor(req))
        : Ads.transition(req.origin, req.params.id, req.params.action, req.body || {}, actor(req)))))
    .get("/admin/slots", requireAdmin, handle((req) => Ads.slots(req.origin)))
    .put("/admin/slots/:slot", requireAdmin, handle((req) => Ads.setSlot(req.origin, req.params.slot, req.body || {}, actor(req))))
    .get("/admin/analytics", requireAdmin, handle((req) => Ads.analytics(req.origin, req.query)))
    .get("/admin/export.csv", requireAdmin, async (req, res) => {
        try {
            const { filename, csv } = await Ads.exportCsv(req.origin, req.query);
            res.set({ "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${filename}"`, "Cache-Control": "no-store" });
            return res.send(csv);
        } catch (e) {
            return res.status(e instanceof AdminError ? e.status : 500).json({ status: "error", message: e.message });
        }
    })
    .post("/admin/upload", requireAdmin, handle(async (req) => {
        const f = req.files?.file;
        if (!f || Array.isArray(f)) throw new AdminError("invalid_value", "Send one file in the field 'file'");
        const kind = sniff(f.data);
        if (!kind) throw new AdminError("invalid_value", "Only WebP, PNG or JPEG images and MP4 videos");
        const max = kind === "mp4" ? 8 : 2;
        if (f.data.length > max * 1024 * 1024) throw new AdminError("invalid_value", `${kind === "mp4" ? "Videos" : "Images"} are at most ${max} MB`);
        const name = `${crypto.randomBytes(16).toString("hex")}.${kind}`;
        await mkdir(MEDIA_DIR(), { recursive: true });
        await writeFile(path.join(MEDIA_DIR(), name), f.data, { flag: "wx" });
        return { url: `/api/v1/ads/media/${name}`, type: TYPES[kind], bytes: f.data.length };
    }));

export default router;
