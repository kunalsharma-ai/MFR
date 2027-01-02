import { withService } from "./serviceHosts.js";

/** The team can open what a member got (member/sentMail.js). Loaded late: the models need this folder first. Nobody waits for it. */
const remember = (headers, to, subject, content, answer) => void import("../member/sentMail.js").then((m) => m.keep(headers?.origin, to, subject, content, answer)).catch((e) => console.error("sent mail not kept:", e.message));

// Sends through the email service. Never throws, and never sends an empty email: when the template could not be
// built (getMailer answered with an error) or the service can't be reached, the answer is { status: 0, data: { error } }
// and mailOk() reports "not sent".
async function sendMail(headers, to, subject, content, cc = null, bcc = null, attachments = null) {
    const empty = content == null || content === "" || (typeof content === "object" && !Array.isArray(content) && (content.error || content.status === "error"));
    if (empty) return { status: 0, data: { error: "no email content (the email template was not built)" } };
    try {
        // host: EMAIL_SERVICE_URL, else email:3000, else api-email:3000 (utils/serviceHosts.js)
        const answer = await withService("email", headers, (api) => api.post(`/email`, { to, subject, content, cc, bcc, attachments }));
        remember(headers, to, subject, content, answer);
        return answer;
    } catch (e) {
        console.error("email service unavailable:", e.message);
        return { status: 0, data: { error: e.message } };
    }
}
export default sendMail;
