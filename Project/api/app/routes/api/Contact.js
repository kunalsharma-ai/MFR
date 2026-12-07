// Public contact (issue #204, Dec 2026): the website's 24/7 Live Help form (POST /api/v1/contact/lead) and the Contact
// page (PUT /api/v1/contact) posted to endpoints that did not exist (/api/chat-leads on the static website server, and
// /api/v1/contact), so every message failed with "We couldn't send that just now".
// A message becomes a support ticket (department "website", the same tickets the team answers in the admin console)
// and the support team gets the usual "ticket created" e-mail. Nothing is e-mailed to the address the visitor typed,
// so the form cannot be used to send mail to someone else. Limited per IP; a filled honeypot ("website") is dropped.
import express from "express";
import { Support as supportController, User } from "../../controller/index.js";
import { expressRoute, getMailer, sendMail } from "../../utils/index.js";
import { limit } from "../../utils/security.js";

const router = express.Router();
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const text = (v, max) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

class ContactError extends Error {
    constructor(message) { super(message); this.status = 400; this.code = "bad_contact"; this.expose = true; }
}

async function createTicket(req, { kind, name, email, phone, country, topic, message, page }) {
    if (!name) throw new ContactError("Please tell us your name.");
    if (!EMAIL_RE.test(email)) throw new ContactError("Please enter a valid email address.");
    if (!message) throw new ContactError("Please type your question.");
    const rows = [
        ["Name", name], ["Email", email], phone ? ["Phone", phone] : null, country ? ["Country", country] : null,
        topic ? ["Topic", topic] : null, page ? ["Page", page] : null,
    ].filter(Boolean);
    const description = `<p>${esc(message).replace(/\n/g, "<br>")}</p><p>${rows.map(([k, v]) => `<b>${k}:</b> ${esc(v)}`).join("<br>")}</p>`;
    const issueRaisedBy = { name, email };
    const data = await supportController.create({
        subject: `${kind === "lead" ? "Live Help" : "Contact form"}: ${message.slice(0, 80)}`,
        issueRaisedBy,
        description,
        category: topic || "general",
        department: "website",
        tags: ["website", kind === "lead" ? "live-help" : "contact"],
        attachments: [],
    });
    // the team is told the same way as for a member's ticket; a mail failure never loses the message
    try {
        User.request = req;
        const team = await User.list({ role: { $in: ["admin", "root", "agent"] } });
        const toTeam = await getMailer("support", "ticket-created-team", { user: issueRaisedBy, data });
        for (const m of team) {
            await sendMail({ origin: req.origin, "content-type": "application/json" }, m.mail, "My Frequent Rewards: Support Ticket Created", toTeam.data);
        }
    } catch (e) {
        console.log("contact: team mail failed", e?.message);
    }
    return { ticketNo: data.ticketNo };
}

const ok = { message: "Thanks, your message has reached our support team. We usually reply within 24 to 72 business hours." };

router.post("/lead", limit(5, 60, "You have sent several messages. Please wait a while or email us."), expressRoute(async (req) => {
    const b = req.body || {};
    if (b.website) return { ...ok, data: {} }; // honeypot: look like success, store nothing
    if (b.consent !== true) throw new ContactError("Please agree so we can reply.");
    const data = await createTicket(req, {
        kind: "lead", name: text(b.name, 80), email: text(b.email, 120).toLowerCase(), phone: text(b.phone, 30),
        country: text(b.country, 60), message: String(b.question ?? "").trim().slice(0, 2000), page: text(b.page, 200),
    });
    return { ...ok, data };
}, supportController));

router.put("/", limit(5, 60, "You have sent several messages. Please wait a while or email us."), expressRoute(async (req) => {
    const b = req.body || {};
    if (b.website) return { ...ok, data: {} };
    const data = await createTicket(req, {
        kind: "contact", name: text(b.name, 80), email: text(b.email, 120).toLowerCase(), topic: text(b.topic, 60),
        message: String(b.message ?? "").trim().slice(0, 2000),
    });
    return { ...ok, data };
}, supportController));

export default router;
