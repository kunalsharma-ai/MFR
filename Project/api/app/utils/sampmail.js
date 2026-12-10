// One-time-code emails through SampMail Core (pilot, Dec 2026). Off unless all three are set:
//   SAMPMAIL_API_URL   e.g. https://core-api.example.com
//   SAMPMAIL_API_KEY   smk_… key for the MFR OTP module (keep it in the server's secrets, never in this repo)
//   SAMPMAIL_ORIGINS   comma-separated site origins that use SampMail, e.g. https://myfrequentrewards.com
// Optional: SAMPMAIL_OTP_EXPIRES_IN (seconds, default 3600: a code email not sent by then is dropped),
//           SAMPMAIL_TIMEOUT_MS (default 8000).
// When SampMail is off, can't be reached or refuses the message, the email goes through the usual email service
// (sendMail), so a sign-up never loses its code because of the pilot. An address SampMail has suppressed (hard
// bounce or spam complaint) is reported as not sent, without falling back: that address doesn't take mail.
// The answer has sendMail's shape ({ status, data }) so mailOk() works unchanged.
import crypto from "node:crypto";
import sendMail from "./sendMail.js";

export function sampmailFor(origin, env = process.env) {
    const url = String(env.SAMPMAIL_API_URL || "").trim().replace(/\/+$/, "");
    const key = String(env.SAMPMAIL_API_KEY || "").trim();
    const origins = String(env.SAMPMAIL_ORIGINS || "").split(",").map((s) => s.trim().replace(/\/+$/, "").toLowerCase()).filter(Boolean);
    const o = String(origin || "").trim().replace(/\/+$/, "").toLowerCase();
    if (!url || !key || !o || !origins.includes(o)) return null;
    return { url, key };
}

const num = (v, d) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : d);

export async function sendOtpMail(headers, to, subject, content, { env = process.env, fetchImpl = globalThis.fetch, fallback = sendMail, log = console } = {}) {
    const empty = content == null || content === "" || typeof content !== "string";
    const target = empty ? null : sampmailFor(headers?.origin, env);
    if (!target) return fallback(headers, to, subject, content);

    // same recipient + subject + content within the key's lifetime = the same email (double clicks don't send twice)
    const idempotency_key = "mfr-" + crypto.createHash("sha256").update(`${to}\n${subject}\n${content}`).digest("hex").slice(0, 40);
    const expires_in = Math.min(86400, Math.max(30, Math.round(num(env.SAMPMAIL_OTP_EXPIRES_IN, 3600))));
    let res, data;
    try {
        res = await fetchImpl(`${target.url}/v1/send`, {
            method: "POST",
            headers: { authorization: `Bearer ${target.key}`, "content-type": "application/json" },
            body: JSON.stringify({ to, content: { subject, html: content }, idempotency_key, expires_in }),
            signal: AbortSignal.timeout(num(env.SAMPMAIL_TIMEOUT_MS, 8000)),
        });
        data = await res.json().catch(() => null);
    } catch (e) {
        log.error?.("sampmail fallback:", e.name === "TimeoutError" ? "timed out" : e.message);
        return fallback(headers, to, subject, content);
    }
    if (res.status === 202 && data && data.status === "suppressed") {
        return { status: 0, data: { error: "address suppressed in SampMail (bounced or complained)", via: "sampmail", id: data.id } };
    }
    if (res.status === 202 && data && data.id) return { status: 202, data: { via: "sampmail", id: data.id, status: data.status } };
    log.error?.("sampmail fallback: HTTP", res.status, data?.message || "");
    return fallback(headers, to, subject, content);
}
export default sendOtpMail;
