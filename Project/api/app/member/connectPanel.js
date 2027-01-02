// What SampConnect (connect.js) needs from this panel: its name, whether a teen's guardian agreed to the panel at all, who
// that guardian is, and its mail service.
import { sendMail as send } from "../utils/index.js";
import { TeenGuardian, TeenRegistration, User } from "../model/index.js";
// signUp: where a parent without an account creates one. page: where a click on a notification opens SampConnect. alertsName: how an alert about a new survey names this panel
export const BRAND = { name: "MyFrequentRewards", color: "#3b4fe4", light: "#a5b4fc", privacy: "/privacy", logo: () => process.env.MAIL_LOGO_MFR || "https://mailer.frequentresearch.com/mailer/v7/brand/mfr-mark.png", page: "/member/connect?o=", signUp: "/sign-up", alertsName: "MyFrequentRewards" };
export { guardianAgreed } from "./socialRewardsPanel.js";

/** The parent of a teen whose consent is given: { email, name }, or null. Also while the teen has no password yet. */
export async function parentOf(req) {
    const reg = await TeenRegistration.findOne({ teen: req.user._id, origin: req.origin, status: { $in: ["active", "pending_password"] } }).sort({ createdAt: -1 }).lean();
    const g = reg && (await TeenGuardian.findById(reg.guardian).lean());
    return g?.email ? { email: g.email, name: g.name?.first || "" } : null;
}

/** The member account with this e-mail address, or null. */
export const accountOf = (origin, email) => User.findOne({ origin, mail: String(email || "").trim().toLowerCase(), isDeleted: { $ne: true } }).lean();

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
