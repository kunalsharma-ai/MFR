import { HttpError, asyncHandler, API } from "express-web-tools"
import express from "express";
import { expressRoute, expressView, isAuthenticated, fsLogger, Mutate, Token } from "../../utils/index.js"
import JWT from "jsonwebtoken";
import { limit } from "../../utils/security.js";
import { fileAccountAction, checkPassword, myRequests, AccountActionError } from "../../member/accountActions.js";
import { start as startSession } from "../../utils/memberSession.js";
import {
  User as userController
} from "../../controller/index.js";

const router = express.Router();
router
  .route(["/socials", "/social"])
  .get(
    expressRoute(async (req) => {
      let { token } = req.query;
      if (!token) return { redirect: "/?signup=1" };
      // The sign-on service's key comes from the environment. It used to be written here in the code, so anyone who
      // saw the code could make a token for any e-mail and be signed in as that member. Without the key social
      // sign-on is off. Tokens must be HS256 and at most 15 minutes old.
      const key = process.env.SOCIAL_JWT_SECRET;
      if (!key || key.length < 32) return { redirect: "/?signup=1" };
      let info;
      try {
        info = JWT.verify(String(token), key, { algorithms: ["HS256"], maxAge: "15m" });
      } catch (e) {
        return { redirect: "/?signup=1" };
      }
      if (!info.email) {
        let searchParams = new URLSearchParams(info);
        return {
          redirect: `/?signup=1&${searchParams.toString()}`
        };
      }
      const user = await userController.findOne({ mail: String(info.email).trim().toLowerCase() });
      if (!user) {
        let searchParams = new URLSearchParams(info);
        return {
          redirect: `/?signup=1&${searchParams.toString()}`
        };
      }
      // deleted, held or deactivated from MADP (admin/members.js): no session (9 Dec 2026)
      if (user.memberStatus === "deleted") return { message: "This account does not exist.", redirect: "/login?deleted=1" };
      if (["suspended", "banned", "closed"].includes(user.memberStatus)) return { message: "This account is not active. Please contact support.", redirect: "/login?inactive=1" };
      // not verified yet: back to the site's "verify your email" prompt, with no session and nothing about the account
      if (user?.isVerified?.email === "unverified") return { redirect: `/?verifyemail=${encodeURIComponent(user.mail)}` }
      token = Token.generate({
        _id: user._id,
        category: user.category,
        email: user.mail,
        phone: user.phone,
        name: user.name,
        origin: user.origin,
        role: user.role ?? "",
        sid: await startSession(req, user, "social"), // Settings > Sessions (issue #112)
      })
      // No `redirect` here: expressRoute sets the login cookie for a token and then sends the member to
      // /member/dashboard itself. A redirect returned with the token skipped the cookie, so a social sign-in
      // landed on the dashboard logged out and bounced back to the home page.
      return { message: "", data: [], token }
    },
      userController
    )
  )
  .post(
    asyncHandler(
      async (req, res) => {
        let socialUrl = process.env.socials;
        if (!socialUrl) throw new HttpError(404, "Social signon is not allowed")
        let temp = new URL(socialUrl);
        let api = new API(
          {
            baseURL: `${temp.origin}`,
            useHttps: (temp.protocol === "https:")
          }
        )

        let resp = await api.get(temp.pathname.replace(/^\//, ""));
        return res.json({
          status: "success",
          data: resp?.data?.data?.providers
        });
      }
    )
  )
// "Delete or Deactivate Account" page (My Account): files the member's request for the support team. Nothing on the
// account changes here; see member/accountActions.js. The member types their password again.
router.post("/delete", limit(10, 15), isAuthenticated, async (req, res) => {
  try {
    const data = await fileAccountAction(req.user, req.origin, req.body || {});
    res.json({ status: "success", message: "Your request has been sent to our Support Team.", data });
  } catch (e) {
    if (e instanceof AccountActionError) return res.status(e.status).json({ status: "error", error: e.code, message: e.message });
    fsLogger.Log(`auth/delete failed: ${e?.message}`);
    res.status(500).json({ status: "error", error: "server_error", message: "Something went wrong. Please try again." });
  }
});
// The page asks for the member's password at its Verify step: checked here against the signed-in account, no captcha
// (the member is already signed in). Same answer shape as MyHealthOpinions' /auth/delete/verify.
router.post("/delete/verify", limit(10, 15), isAuthenticated, async (req, res) => {
  try {
    await checkPassword(req.user, req.origin, req.body?.password);
    res.json({ status: "success", message: "Password confirmed.", data: [] });
  } catch (e) {
    if (e instanceof AccountActionError) return res.status(e.status).json({ status: "error", error: e.code, message: e.message, data: [] });
    fsLogger.Log(`auth/delete/verify failed: ${e?.message}`);
    res.status(500).json({ status: "error", error: "server_error", message: "Something went wrong. Please try again.", data: [] });
  }
});
// The member's own account requests, newest first: My Account shows the open one ("Request in progress").
router.get("/delete", isAuthenticated, async (req, res) => {
  try {
    res.set("Cache-Control", "no-store").json({ status: "success", data: await myRequests(req.user, req.origin) });
  } catch (e) {
    fsLogger.Log(`auth/delete list failed: ${e?.message}`);
    res.status(500).json({ status: "error", error: "server_error", message: "Something went wrong. Please try again." });
  }
});
export default router;
