// What SampConnect (connect.js) needs from this panel: its name, whether a teen's guardian agreed to the panel at all, who
// that guardian is, and its mail service.
import { sendMail as send } from "../utils/index.js";
import { guardianOf } from "../engagement/teens.js";
// page: where a click on a notification opens SampConnect. alertsName: how an alert about a new survey names this panel
export const BRAND = { name: "MyFrequentRewards", color: "#3b4fe4", light: "#a5b4fc", privacy: "/privacy", logo: () => process.env.MAIL_LOGO_MFR || "https://mailer.frequentresearch.com/mailer/v7/brand/mfr-mark.png", page: "/member/connect?o=", alertsName: "MyFrequentRewards" };
export { guardianAgreed } from "./socialRewardsPanel.js";

/** The parent of a signed-in teen with an active registration: { email, name }, or null. */
export async function parentOf(req) {
    const found = await guardianOf(req.user._id, req.origin);
    return found?.guardian?.email ? { email: found.guardian.email, name: found.guardian.name?.first || "" } : null;
}

/** True only when the mail service took it; its client answers with a status instead of throwing. */
export async function sendMail(req, to, subject, html) {
    try {
        const r = await send({ origin: req.origin, "content-type": "application/json" }, to, subject, html);
        return r?.status >= 200 && r.status < 300 && r.data?.status !== "error" && !r.data?.error;
    } catch (e) {
        console.error("connect mail not sent:", e.message);
        return false;
    }
}
