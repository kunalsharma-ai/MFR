// Member chat with the panel team (Messages page, Dec 2026). The member side of member/chat.js; the team answers
// from MADP over /api/v1/admin/chat (admin/chat.js). Signed-in members only, their own conversation only.
//   GET  /api/v1/chat           ?before=<message id>   the conversation and its latest messages (oldest first)
//   GET  /api/v1/chat/unread                           { n } team messages not read yet (menu badge)
//   POST /api/v1/chat/messages  { text, topic?, clientId? }   send a message (clientId makes a retry land once)
//   POST /api/v1/chat/read                             mark the team's messages read
import express from "express";
import { User } from "../../model/index.js";
import { handle, limit, fail } from "../../engagement/http.js";
import * as C from "../../member/chat.js";

const wrap = (fn) => handle(async (req, res) => {
    try {
        return await fn(req, res);
    } catch (e) {
        if (e instanceof C.ChatError) fail(e.code, e.message, e.status);
        throw e;
    }
});

async function me(req) {
    const u = await User.findOne({ _id: req.user?._id, origin: req.origin, isDeleted: { $ne: true } }).select("category name mail").lean();
    if (!u) fail("not_member", "Sign in as a member to use messages", 403);
    return u;
}

const router = express.Router();
router
    .get("/", wrap(async (req) => C.mine((await me(req))._id, req.origin, { before: req.query.before })))
    .get("/unread", wrap(async (req) => C.unread((await me(req))._id, req.origin)))
    // 20 messages in 10 minutes is plenty for a person and stops a stuck script
    .post("/messages", limit(20, 10), wrap(async (req) => C.memberSend(await me(req), req.origin, req.body || {})))
    .post("/read", wrap(async (req) => C.memberRead((await me(req))._id, req.origin)));

export default router;
