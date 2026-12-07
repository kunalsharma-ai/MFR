// Profile photo rule (Dec 2026): a member's profile picture is at most 200 KB.
//
// The member hub crops the photo and shrinks it in the browser (WebP, normally well under the limit) before it goes to
// the storage service (POST /api/v1/upload/image, served by the separate `storage` container). The storage service is
// also used for support attachments and other images, so the limit is not set there. Instead, when a member saves a
// photo on their account (PUT /api/v1/me or PUT /api/v1/user/:id with {profilePicture}), this module checks it:
//   - null / "" / the default placeholder: always allowed (removing the photo)
//   - anything else must be an image the storage service holds (/storage/... path, or a full URL with that path)
//   - the API reads the stored file from the storage service and refuses it when it is over 200 KB or is not a
//     WebP, PNG or JPEG image
// Settings (environment):
//   STORAGE_INTERNAL_URL   where the API reaches the storage service (default http://storage:3000, the same address
//                          the gateway uses)
//   PROFILE_PHOTO_CHECK    "off" skips the size check (the path check still runs), e.g. if the API cannot reach storage

export const PHOTO_MAX_BYTES = 200 * 1024;
const DEFAULT_PIC = "/images/logo/user.png";
const PATH_RE = /^\/storage\/[A-Za-z0-9_\-/]+\.(webp|png|jpe?g)$/i;

export class PhotoError extends Error {
    constructor(message, code = "photo_invalid", status = 400) {
        super(message);
        this.expose = true;
        this.code = code;
        this.status = status;
    }
}

// the stored file's own first bytes decide its type
export function sniffImage(buf) {
    if (!buf || buf.length < 12) return null;
    if (buf.subarray(0, 4).toString("ascii") === "RIFF" && buf.subarray(8, 12).toString("ascii") === "WEBP") return "webp";
    if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "png";
    if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "jpg";
    return null;
}

// "/storage/1/images/x.webp" or "https://host/storage/1/images/x.webp" -> "/storage/1/images/x.webp"; else null
export function storagePath(value) {
    let p;
    try { p = new URL(String(value), "http://local.invalid").pathname; } catch { return null; }
    if (p.includes("..") || p.includes("//")) return null;
    return PATH_RE.test(p) ? p : null;
}

const isEmpty = (v) => v === null || v === undefined || v === "";

// Reads at most limit + 1 bytes of the response, so a huge file is never held in memory.
async function readCapped(res, limit) {
    const chunks = [];
    let total = 0;
    if (!res.body) return { total: 0, head: Buffer.alloc(0) };
    const reader = res.body.getReader();
    try {
        while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            total += value.length;
            if (chunks.reduce((n, c) => n + c.length, 0) < 16) chunks.push(Buffer.from(value));
            if (total > limit) break;
        }
    } finally {
        reader.cancel().catch(() => {});
    }
    return { total, head: Buffer.concat(chunks) };
}

// Returns the value to save (unchanged) or throws a PhotoError the member can read.
export async function checkProfilePhoto(value, opts = {}) {
    if (isEmpty(value)) return null;
    if (typeof value !== "string") throw new PhotoError("Please upload your photo again.");
    if (value.includes(DEFAULT_PIC)) return value;
    const p = storagePath(value);
    if (!p) throw new PhotoError("Please upload your photo from My Account.");
    const env = opts.env || process.env;
    if (String(env.PROFILE_PHOTO_CHECK || "").toLowerCase() === "off") return value;

    const base = String(opts.base || env.STORAGE_INTERNAL_URL || "http://storage:3000").replace(/\/+$/, "");
    const limit = opts.limit || PHOTO_MAX_BYTES;
    const fetchImpl = opts.fetch || fetch;
    let res;
    try {
        res = await fetchImpl(`${base}${p}`, { redirect: "error", signal: AbortSignal.timeout(opts.timeoutMs || 8000) });
    } catch {
        throw new PhotoError("We couldn't check that photo right now. Please try again.", "photo_unchecked", 503);
    }
    if (res.status !== 200) {
        res.body?.cancel?.().catch?.(() => {});
        throw new PhotoError("We couldn't find that photo. Please upload it again.", "photo_missing");
    }
    const declared = Number(res.headers?.get?.("content-length"));
    if (Number.isFinite(declared) && declared > limit) {
        res.body?.cancel?.().catch?.(() => {});
        throw new PhotoError("Profile photos must be 200 KB or smaller.", "photo_too_large", 413);
    }
    const { total, head } = await readCapped(res, limit);
    if (total > limit) throw new PhotoError("Profile photos must be 200 KB or smaller.", "photo_too_large", 413);
    if (!sniffImage(head)) throw new PhotoError("Please choose a JPG, PNG or WebP photo.", "photo_type");
    return value;
}

// For the update routes: checks body.profilePicture when the body sets it (no-op otherwise).
export async function guardProfilePhoto(body, opts) {
    if (body && Object.prototype.hasOwnProperty.call(body, "profilePicture")) {
        body.profilePicture = await checkProfilePhoto(body.profilePicture, opts);
    }
    return body;
}
