// Where members' screenshots ("I follow MFR" requests and Social Media Rewards) are kept and read back.
//
// They are kept in the panel's own database (collection SocialShot), so they survive a new image and the server needs no
// folder for them (Kunal, 2026-12-29: only the image changes on the server). Each has a random 24-character name.
// A copy also goes to the first folder that can be written, because the panel's own /admin/socials page looks there and
// older screenshots are only there: MFR_SOCIAL_SHOTS if set, else /src/public/social/screenshots, else uploads/social under
// the working folder, else the temp folder. A folder that can't be written is no problem.
import fs from "fs";
import os from "os";
import path from "path";
import mongoose from "mongoose";

const MIME = { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", gif: "image/gif" };
const dirs = () => [...new Set([
    process.env.MFR_SOCIAL_SHOTS,
    "/src/public/social/screenshots",
    path.join(process.cwd(), "uploads", "social"),
    path.join(os.tmpdir(), "mfr-social-screenshots"),
].filter(Boolean))];
const kept = () => mongoose.connection.db.collection("SocialShot");
const baseOf = (name) => path.basename(String(name || ""));
const filesOf = (name) => dirs().map((d) => path.join(d, name)).filter((f) => fs.existsSync(f) && fs.statSync(f).isFile());

/** Saves an uploaded file (express-fileupload). Throws when the database can't keep it. */
export async function storeShot(name, shot) {
    const data = shot.data?.length ? shot.data : fs.readFileSync(shot.tempFilePath);
    await kept().insertOne({ _id: baseOf(name), data, createdAt: new Date() });
    for (const dir of dirs()) {
        try {
            fs.mkdirSync(dir, { recursive: true });
            fs.writeFileSync(path.join(dir, baseOf(name)), data);
            return;
        } catch { /* not writable: the next one */ }
    }
}

/** { contentType, data (Buffer) } of a stored screenshot, or null when it is gone. */
export async function readShot(name) {
    const base = baseOf(name);
    if (!base) return null;
    const contentType = MIME[path.extname(base).slice(1).toLowerCase()] || "application/octet-stream";
    const row = await kept().findOne({ _id: base }, { promoteBuffers: true });
    if (row) return { contentType, data: row.data };
    const [file] = filesOf(base);
    return file ? { contentType, data: fs.readFileSync(file) } : null;
}

/** The same as MADP reads it (data in base64); null when it is gone or can't be read. */
export async function shotForMadp(name) {
    try {
        const shot = await readShot(name);
        return shot ? { ...shot, data: shot.data.toString("base64") } : null;
    } catch {
        return null;
    }
}

export async function removeShot(name) {
    const base = baseOf(name);
    if (!base) return;
    await kept().deleteOne({ _id: base });
    for (const f of filesOf(base)) try { fs.unlinkSync(f); } catch { /* already gone */ }
}
