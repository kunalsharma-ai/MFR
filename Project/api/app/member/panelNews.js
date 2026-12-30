// "New survey" and "new profile" of this panel, for the bell of the dashboard and for SampConnect inside it (MADP Panel API
// Contract 1.22.0, admin.connect, `news`; approved by Kunal on 30 Dec 2026).
//
//   - Off until MADP switches it on for this panel; teens have a switch of their own and need their parent's yes to the
//     panel first. Only what came after the switch counts, so switching it on never announces old surveys.
//   - The answer says which kind, how many and when the newest came. Never a name, a topic or a link: a survey's name can
//     tell something about a person's health, and somebody may look over the member's shoulder.
//   - Only the member's own dashboard asks here. It passes the numbers to the SampConnect frame in the same browser
//     (Connect.jsx); this server sends SampConnect's server nothing about surveys or profiles.
// The same file is used by the T2O, MFR and MHO backends; only panelNewsSource.js differs.
import mongoose from "mongoose";
import { ConnectSetting } from "../model/index.js";
import { BRAND, guardianAgreed } from "./connectPanel.js";
import { newProfiles, newSurveys } from "./panelNewsSource.js";

const KEEP = 7 * 24 * 60 * 60 * 1000; // older than a week is not news any more
const EVERY = 45_000, MAX = 5000; // each member's answer is worked out at most once in this time
const answers = new Map();

/** The setting as MADP sends it. `before`: what is kept now; a switch that stays on keeps its moment. */
export function newsSetting(v, before, now = new Date()) {
    if (v === undefined || v === null) return before || null; // a MADP from before 1.22.0
    if (typeof v !== "object" || typeof v.adults !== "boolean" || typeof v.teens !== "boolean") return undefined;
    return { adultsSince: v.adults ? before?.adultsSince || now : null, teensSince: v.teens ? before?.teensSince || now : null };
}
export const newsOut = (n) => ({ adults: Boolean(n?.adultsSince), teens: Boolean(n?.teensSince) });

const isTeen = (u) => String(u?.category || "").toLowerCase().includes("minor");
const OFF = Object.freeze({ on: false, panel: null, items: [] });

/** GET /me/connect/panel: { on, panel, items: [{ kind: "survey" | "profile", count, at }] }. */
export async function panelNewsFor(req, now = new Date()) {
    // an admin looking at a member's dashboard is not that member
    if (!req.user?._id || req.user.isApp || req.adminSession) return OFF;
    const key = `${req.origin}:${req.user._id}`, had = answers.get(key);
    if (had && now - had.at < EVERY) return had.news;
    const news = work(req, now);
    answers.delete(key);
    answers.set(key, { at: now, news });
    if (answers.size > MAX) answers.delete(answers.keys().next().value); // the oldest
    news.catch(() => answers.delete(key));
    return news;
}

async function work(req, now) {
    const teen = isTeen(req.user);
    const set = (await ConnectSetting.findOne({ origin: req.origin }).select("news").lean())?.news;
    const since = teen ? set?.teensSince : set?.adultsSince;
    if (!since || (teen && !(await guardianAgreed(req)))) return OFF;
    // what was there before they joined is not new to them
    const joined = new mongoose.Types.ObjectId(String(req.user._id)).getTimestamp();
    const from = new Date(Math.max(now - KEEP, new Date(since).getTime(), joined.getTime()));
    const [surveys, profiles] = await Promise.all([newSurveys(req, from, now), newProfiles(req, from, now)]);
    const item = (kind, dates) => dates.length ? [{ kind, count: Math.min(99, dates.length), at: new Date(Math.max(...dates.map((d) => new Date(d).getTime()))).toISOString() }] : [];
    return { on: true, panel: BRAND.alertsName, items: [...item("survey", surveys), ...item("profile", profiles)] };
}

/** For tests: forget what was worked out. */
export const forgetPanelNews = () => answers.clear();
