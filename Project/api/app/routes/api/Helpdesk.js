// Member Help desk (/api/v1/helpdesk): Help Centre search, Raise a ticket, My tickets, replies and "Did this solve
// it?", answered by MADP's automated support through app/member/helpdesk.js. Members only; the panel's own
// /api/v1/support tickets are unchanged and stay in use while MADP_SUPPORT_URL / MADP_SUPPORT_KEY are not set.
import express from "express";
import * as H from "../../member/helpdesk.js";

const router = express.Router();
// A ticket may carry one 2 MB screenshot (base64), more than the app-wide JSON limit (server.js skips this path).
router.use(express.json({ limit: "4mb" }));

const send = (fn) => async (req, res) => {
    try {
        const data = await fn(req, res);
        res.set("Cache-Control", "no-store");
        return res.json({ status: "success", message: "", data });
    } catch (e) {
        if (e instanceof H.HelpdeskError) return res.status(e.status).json({ status: "error", code: e.code, message: e.message, ...(e.fields ? { fields: e.fields } : {}) });
        console.log("helpdesk error", e?.message);
        return res.status(500).json({ status: "error", code: "server", message: "Something went wrong" });
    }
};

router.get("/status", send(() => H.status()));
router.get("/topics", send(H.topics));
router.get("/faq", send(H.faq));
router.post("/faq/:id/view", send(H.faqView));
router.post("/faq/:id/feedback", send(H.faqFeedback));
router.get("/pickers", send(H.pickers));
router.get("/tickets", send(H.listTickets));
router.post("/tickets", send(H.createTicket));
router.get("/unread", send(H.unread));
router.get("/tickets/:no", send(H.thread));
router.post("/tickets/:no/messages", send(H.reply));
router.post("/tickets/:no/feedback", send(H.feedback));
router.post("/tickets/:no/clarify", send(H.clarify));
router.get("/tickets/:no/attachments/:id", async (req, res) => {
    try {
        const r = await H.screenshot(req);
        res.set({ "Content-Type": r.type, "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" });
        return res.send(r.raw);
    } catch (e) {
        const status = e instanceof H.HelpdeskError ? e.status : 500;
        return res.status(status).json({ status: "error", message: e instanceof H.HelpdeskError ? e.message : "Something went wrong" });
    }
});

export default router;
