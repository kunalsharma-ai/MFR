// POST /api/v1/validator/email { email } -> { status, message, valid, reason, data: { valid, reason } }
// Public, rate limited. The sign-up and change-of-e-mail forms ask it while the visitor types; it was called by the
// sites but missing on the server, so every address passed. Says only whether this address can be used for a new
// account: the format, not a temporary inbox (utils/signupGuard.js), and a domain that receives mail (MX record).
// Never says whether someone is registered (that is POST /api/v1/user/check). The sign-up itself checks again.
import express from "express";
import dns from "dns";
import rateLimit from "express-rate-limit";
import { disposableReason, MESSAGES } from "../../utils/signupGuard.js";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MX_TIMEOUT_MS = 4000;

const clientKey = (req) => String(req.clientIP || (req.headers["x-forwarded-for"] || "").split(",")[0].trim() || req.ip || "unknown");
const validatorLimit = rateLimit({
    windowMs: 10 * 60 * 1000,
    limit: 60,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    validate: false,
    keyGenerator: clientKey,
    handler: (req, res) => res.status(429).json({ status: "error", message: "Too many checks. Please wait a few minutes and try again." }),
});

/** true / false when DNS answered, null when it couldn't be asked in time (the caller then lets the address pass). */
export async function hasMx(domain, resolve = dns.promises.resolveMx) {
    let timer;
    try {
        const r = await Promise.race([
            resolve(domain),
            new Promise((_, no) => { timer = setTimeout(() => no(Object.assign(new Error("timeout"), { code: "ETIMEOUT" })), MX_TIMEOUT_MS); }),
        ]);
        return Array.isArray(r) && r.length > 0;
    } catch (e) {
        return ["ENOTFOUND", "ENODATA", "ENODOMAIN", "NXDOMAIN"].includes(e?.code) ? false : null;
    } finally {
        clearTimeout(timer);
    }
}

export async function checkEmail(email, resolve) {
    const m = String(email ?? "").trim().toLowerCase();
    if (!EMAIL_RE.test(m) || m.length > 254) return { valid: false, reason: "format", message: "Please enter a valid e-mail address." };
    if (disposableReason(m)) return { valid: false, reason: "disposable", message: MESSAGES.disposable };
    const mx = await hasMx(m.slice(m.lastIndexOf("@") + 1), resolve);
    if (mx === false) return { valid: false, reason: "no_mail_server", message: "This e-mail domain doesn't receive mail. Please check the address." };
    return { valid: true, reason: "", message: "" };
}

const router = express.Router();
router.post("/email", validatorLimit, async (req, res) => {
    const r = await checkEmail(typeof req.body?.email === "string" ? req.body.email : "");
    res.json({ status: "success", message: r.message, valid: r.valid, reason: r.reason, data: { valid: r.valid, reason: r.reason } });
});
export default router;
