// Where members' "I follow MFR" screenshots are kept (routes/api/Socials.js) and read back (admin/socialfollows.js).
// Each gets a random 24-character name. The first folder that can be written is used: MFR_SOCIAL_SHOTS if set (mount a
// volume there, writable by the API's user, so screenshots survive a redeploy; outside /src/public keeps them private,
// but the panel's own /admin/socials page then can't show them, MADP always can), else /src/public/social/screenshots
// (where that page looks), else uploads/social under the working folder, else the temp folder.
import fs from "fs";
import os from "os";
import path from "path";

const dirs = () => [...new Set([
    process.env.MFR_SOCIAL_SHOTS,
    "/src/public/social/screenshots",
    path.join(process.cwd(), "uploads", "social"),
    path.join(os.tmpdir(), "mfr-social-screenshots"),
].filter(Boolean))];

export async function storeShot(name, shot) {
    let last;
    for (const dir of dirs()) {
        try {
            fs.mkdirSync(dir, { recursive: true });
            const file = path.join(dir, name);
            if (typeof shot.mv === "function") await shot.mv(file);
            else fs.writeFileSync(file, shot.data);
            return file;
        } catch (e) {
            last = e;
        }
    }
    throw last || new Error("no folder for screenshots");
}

export function findShot(name) {
    const base = path.basename(String(name || ""));
    if (!base) return "";
    return dirs().map((d) => path.join(d, base)).find((f) => fs.existsSync(f) && fs.statSync(f).isFile()) || "";
}
