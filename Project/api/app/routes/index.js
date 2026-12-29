import express from "express";
import ansRouter from "./api/Answers.js";
import authRouter from "./api/Auth.js";
import batchRouter from "./api/Batch.js"
import categoryRouter from "./api/Category.js";
import feasibilityRouter from "./api/Feasibility.js";
import forgotPassword from "./api/forgotPassword.js";
import questionRouter from "./api/Question.js";
import optionRouter from "./api/Option.js";
import optionsRouter from "./api/options.js";
import surveyRouter from "./api/Survey.js";
import profileRouter from "./api/Profile.js";
import userRouter from "./api/User.js";
import projectRouter from "./api/ProjectLaunch.js";
import supportRouter from "./api/Support.js";
import helpdeskRouter from "./api/Helpdesk.js";
import chatRouter from "./api/Chat.js";
import meResponse from "./api/Response.js";
import llmRouter from "./api/llm.js"
import rewardsRouter from "./api/Rewards.js";
import teenRouter from "./api/Teen.js";
import engagementRouter from "./api/Engagement.js";
import engagementPublicRouter from "./api/EngagementPublic.js";
import contactRouter from "./api/Contact.js";
import changesRouter from "./api/Changes.js";
import { socials as socialsRouter, follow as followRouter } from "./api/Socials.js";

import { parentPage } from "../member/connect.js";
import { workerFile } from "../member/connectWorker.js";
import { isAuthenticated } from "../utils/index.js";
import { requireAdmin } from "../utils/access.js";
import { bindRequest } from "../utils/requestContext.js";
import { securityHeaders, sanitizeInput } from "../utils/security.js";

import meRouter from "./api/Me.js";
import adminRouter from "../admin/routes.js";
import testimonialRouter from "./api/Testimonial.js";
import { requireMadp } from "../admin/auth.js";
import { handle } from "../admin/http.js";
import { discoveryFor } from "../admin/contract.js";
import changeEmail from "./api/changeEmail.js"
import emailValidatorRouter from "./api/EmailValidator.js";
import contentRouter from "./api/Content.js";
import { alerts as alertsRouter, help as helpRouter } from "./api/Inbox.js";
// Fixes this build carries, so anyone can open /api/v1/version and see whether a fix is live (issue #172: QA kept
// testing a server that did not have #166 yet). Add a short name when a fix needs a redeploy to be seen.
const LIVE_FIXES = ["profile-segment-165", "profile-status-172", "profile-zero-reward-175", "db-cpu-completion-188", "option-exists-189", "me-middlename-196", "finished-zero-197", "name-once-199", "location-edit-200", "ticket-author-201", "contact-lead-204", "member-chat", "phone-once-218", "account-care-delete", "ticket-mail-238", "terms-edit-240"];
const router = express.Router();
router
    // every answer gets the browser security headers; member routes run in their own request context (so two
    // requests for different brands can't swap origins) and never see code-running Mongo operators
    .use(securityHeaders)
    // the MADP console's signed admin API sits under the same /api/v1 prefix as the member API (so the gateway's
    // /api/v1/ rule covers it), but is mounted first: it checks its own signature and parses its own body
    .use("/api/v1/admin", adminRouter)
    // MADP Panel API Contract discovery, signed like the admin API: which contract version and capabilities it serves
    .get("/api/v1/contract", requireMadp, handle((req) => discoveryFor(req.adminOrigin)))
    .use("/api/v1", bindRequest, sanitizeInput)
    // which build is running (issues #92 and #93 were an old API image on the server): GIT_SHA / BUILD_DATE are set
    // by `docker build --build-arg GIT_SHA=$(git rev-parse --short HEAD) --build-arg BUILD_DATE=...`
    .get("/api/v1/version", (req, res) => res.json({ status: "success", data: { commit: process.env.GIT_SHA || "unknown", builtAt: process.env.BUILD_DATE || "unknown", fixes: LIVE_FIXES } }))
    // "can this e-mail be used to join?" for the sign-up and change-of-e-mail forms (temporary inbox, mail server)
    .use("/api/v1/validator", emailValidatorRouter)
    .use("/api/v1/llm", llmRouter)
    .use("/api/v1/auth",authRouter)
    .use("/api/v1/answers", ansRouter)
    .use("/api/v1/category", categoryRouter)
    .use("/api/v1/survey", surveyRouter)
    .use("/api/v1/question", questionRouter)
    .use("/api/v1/option", optionRouter)
    .use("/api/v1/options", optionsRouter)
    .use("/api/v1/user", userRouter)
    .use("/api/v1/teen", teenRouter)
    .use("/api/v1/profile", profileRouter)
    .use("/api/v1/forgot-password", forgotPassword)
    .use("/api/v1/change-email", changeEmail)
    .use("/api/v1/feasibility", feasibilityRouter)
    // projects and scheduled e-mail batches are admin tools (project-dev had no sign-in at all, and any member could
    // create projects or schedule e-mails to any address from the brand's sender)
    .use("/api/v1/project-dev", requireAdmin, projectRouter)
    .use("/api/v1/me", isAuthenticated, meRouter)
    .use("/api/v1/response", isAuthenticated, meResponse)
    .use("/api/v1/rewards", isAuthenticated, rewardsRouter)
    .use("/api/v1/support", isAuthenticated, supportRouter)
    // Help desk answered by MADP's automated support (member/helpdesk.js); off until MADP links it over the panel token
    .use("/api/v1/helpdesk", isAuthenticated, helpdeskRouter)
    .use("/api/v1/project", requireAdmin, projectRouter)
    .use("/api/v1/batch", requireAdmin, batchRouter)
    .use("/api/v1/engagement-public", engagementPublicRouter)
    .use("/api/v1/contact", contactRouter) // issue #204: website Live Help and Contact page (public)
    .use("/api/v1/engagement", engagementRouter)
    .use("/api/v1/alerts", isAuthenticated, alertsRouter)
    .use("/api/v1/chat", isAuthenticated, chatRouter)
    .use("/api/v1/help", isAuthenticated, helpRouter)
    .use("/api/v1/content", contentRouter)
    // the page behind the link in the mail to a teen's parent (no sign-in, one-parent token)
    .get("/api/v1/connect-parent", parentPage)
    .post("/api/v1/connect-parent", parentPage)
    // SampConnect's notifications in the browser: a worker and its picture, nothing of a member
    .get("/api/v1/connect-push/:file", workerFile)
    // follow MFR on social media for bonus points: the pages, the member's requests and the admin's decision
    // members' ratings from the About section (Rate us / Reviews); approved in MADP (contract 1.12.0)
    .use("/api/v1/testimonial", testimonialRouter)
    .use("/api/v1/socials", socialsRouter)
    .use("/api/v1/follow-social", followRouter)
    // MADP changed-since feeds (issue #128): members, answers, deletions, rewards, responses. Admin / app token only.
    .use("/api/v1/changes", changesRouter)


// router
//     .use("/api/v1/respondent",respondentRouter)
export default router;