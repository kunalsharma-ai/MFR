// The kind of device and the operating system a member last used (Kunal, 2 Jan 2027; MADP Panel API Contract 1.24.0,
// admin.members.device), so that a survey can be sent to people on a phone, a tablet or a computer.
//   - only two words are kept per member, for example "mobile" and "Android", and when: never the browser string, a
//     device id, the model or an address, so a member can't be recognised by it;
//   - the member area reports it once per visit (PUT /api/v1/me/device). The system comes from the request's own
//     User-Agent; the page adds whether the screen takes touch (an iPad says it is a Mac) and whether a battery is in
//     use, which is the only sign a browser gives of a laptop. A computer without that sign counts as "desktop".
// The same file is used by the T2O, MFR and MHO backends.
import mongoose from "mongoose";
import { User } from "../model/index.js";

export const KINDS = ["mobile", "tablet", "laptop", "desktop"];
export const SYSTEMS = ["Android", "iOS", "Windows", "macOS", "ChromeOS", "Linux", "Other"];
/** An unchanged device is written again after this many days, so MADP can tell how fresh it is. */
const REFRESH_DAYS = 30;

/** { kind, os } from the User-Agent and the page's two hints; null when there is nothing to go by. */
export function deviceOf(ua = "", { touch = 0, battery = false } = {}) {
    const s = String(ua || "").slice(0, 600);
    if (!s.trim() || /bot|crawler|spider|headless/i.test(s)) return null;
    const mac = /Macintosh|Mac OS X/.test(s) && !/iPhone|iPad|iPod/.test(s);
    const ipad = /iPad/.test(s) || (mac && Number(touch) > 1);
    const os = ipad || /iPhone|iPod/.test(s) ? "iOS"
        : /Windows/.test(s) ? "Windows"
        : /Android/.test(s) ? "Android"
        : /CrOS/.test(s) ? "ChromeOS"
        : mac ? "macOS"
        : /Linux|X11/.test(s) ? "Linux" : "Other";
    if (ipad || /Tablet|PlayBook|Silk(?!.*Mobile)/i.test(s) && os !== "Windows" || (os === "Android" && !/Mobile/.test(s))) return { kind: "tablet", os };
    if (os === "iOS" || os === "Android" || /Mobile|Windows Phone/.test(s)) return { kind: "mobile", os };
    return { kind: battery === true ? "laptop" : "desktop", os };
}

/** Keeps the signed-in member's device. An admin signed in as the member changes nothing. */
export async function saveDevice(req, now = new Date()) {
    if (req.adminSession || req.user?.isApp) return { saved: false };
    const d = deviceOf(req.headers?.["user-agent"], { touch: req.body?.touch, battery: req.body?.battery === true });
    if (!d) return { saved: false };
    const _id = new mongoose.Types.ObjectId(String(req.user._id));
    const old = (await User.findOne({ _id, origin: req.origin }).select("device").lean())?.device;
    // a laptop on full charge looks like a desktop: once a battery was seen on the same system, it stays a laptop
    if (d.kind === "desktop" && old?.kind === "laptop" && old.os === d.os) d.kind = "laptop";
    if (old?.kind === d.kind && old.os === d.os && old.at && now - new Date(old.at) < REFRESH_DAYS * 864e5) return { saved: false };
    // updatedAt puts the member in MADP's changes feed
    await User.updateOne({ _id, origin: req.origin }, { $set: { device: { ...d, at: now }, updatedAt: now } }, { timestamps: false });
    return { saved: true };
}

/** As MADP reads it, in the member list and the changes feed. */
export const deviceView = (u) => (KINDS.includes(u?.device?.kind) ? { kind: u.device.kind, os: u.device.os || "Other", at: u.device.at || null } : null);

/** The member list's filters: device=mobile|tablet|laptop|desktop|unknown and os=<one of SYSTEMS>. */
export function deviceFilter(q, f) {
    if (q.device === "unknown") f["device.kind"] = null;
    else if (KINDS.includes(q.device)) f["device.kind"] = q.device;
    if (SYSTEMS.includes(q.os)) f["device.os"] = q.os;
}
