// MADP Panel API Contract discovery (contract 1.4.0, docs/PANEL_API_CONTRACT.md in kunalsharma-ai/MADP).
// GET /api/v1/contract, signed like every /api/v1/admin call (auth.js), tells MADP which contract version this
// admin API speaks and which capabilities it serves, so MADP only calls those. It holds no personal data.
// The read and sync routes (questions, changes feeds) are declared by the T2O backend that serves them.
export const CONTRACT = "madp-panel-api";
export const CONTRACT_VERSION = "1.27.0";

// One entry per group of routes in routes.js.
export const CAPABILITIES = [
    "contract.discovery",
    "admin.members",
    "admin.members.actions",
    "admin.members.engagement",
    "admin.members.duplicates",
    "admin.members.archive",
    "admin.members.delete",
    "admin.trash",
    "admin.question_bank",
    "admin.profiles",
    "admin.about_you",
    "admin.segments",
    "admin.audiences",
    "admin.surveys",
    "admin.points",
    "admin.quality",
    "admin.experts",
    "admin.tickets",
    "admin.messages",
    "admin.chat",
    "admin.help",
    "admin.content",
    "admin.switches",
    "admin.reminders",
    "admin.prize_machines",
    "admin.reports",
    "admin.rewards",
    "admin.draws",
    "admin.offers",
    "admin.engagement",
    "admin.teens",
    "admin.data_requests",
    // the token MADP calls with: lifetime and renew (admin/token.js)
    "admin.token",
    // automated support tickets (admin/support.js): member snapshot and approved actions, contract 1.6.0
    "admin.support.status",
    "admin.support.actions",
    // quality score settings from MADP's Quality thresholds screen (admin/quality.js), contract 1.7.0
    "admin.quality_settings",
    // where the member help desk sends tickets, set by MADP over this token (admin/supportLink.js), contract 1.8.0
    "admin.support.link",
    // e-mail, phone, date of birth and address on the member's request (admin/members.js updateContact), contract 1.9.0
    "admin.members.contact",
    // a new profile, created switched off and empty (admin/qb.js createProfile), contract 1.10.0
    "admin.profiles.create",
    // add, change or retire one answer of a question (admin/qb.js addOption/updateOption/retireOption), contract 1.10.0
    "admin.question_bank.option",
    // members' social follow requests: list, screenshot, approve/reject (admin/socialfollows.js), contract 1.11.0
    "admin.social_follows",
    // members' ratings from the About section: list, approve/reject (admin/ratings.js), contract 1.12.0
    "admin.ratings",
    // the parent or guardian's e-mail on a teen registration still waiting for them (admin/teens.js), contract 1.14.0
    "admin.teens.guardian_address",
    // partner surveys (Supply360): one card with a personal link per member (app/admin/partnerSurveys.js), contract 1.15.0
    "admin.partner_surveys",
    // the "please finish your profile" pop-up of the member area (app/member/profilePrompt.js), contract 1.16.0
    "admin.profile_prompt",
    // a portal message can carry a celebration look (New Year, Festival, Thank you), contract 1.17.0
    "admin.messages.styles",
    // Social Media Rewards: settings, submissions, decision and one-time credit (app/member/socialRewards.js), 1.18.0
    "admin.social_rewards",
    // special-event themes of the member dashboards, sent by MADP (app/member/eventThemes.js), contract 1.19.0
    "admin.event_themes",
    // Connect: SampConnect in the dashboards, switched on by MADP (app/member/connect.js), 1.20.0; who may use it, 1.21.0; new surveys
    // and profiles in the bell and in SampConnect, 1.22.0; when a teen last had the parent asked, 1.23.0
    "admin.connect",
    // the team asks the parents of teens about SampConnect from MADP (adminAskParents in the same file), 1.26.0
    "admin.connect.guardian_asks",
    // what the panel's own e-mails to a member looked like (member/sentMail.js), contract 1.27.0
    "admin.members.outbox",
    // the parents of teens with an active permission (admin/teens.js), contract 1.24.0; their own answer about surveys, 1.25.0
    "admin.teens.parents",
    // a partner survey for a teen: only with teen: true and an active permission (admin/partnerSurveys.js), 1.24.0
    "admin.partner_surveys.teens",
    // phone, tablet or computer, and its system, in the member list and the changes feed (member/device.js), 1.24.0
    "admin.members.device"
];

/** The discovery answer for the signed brand (req.adminOrigin, already checked against MADP_ADMIN_API_ORIGINS). */
export function discoveryFor(origin, env = process.env) {
    return {
        contract: CONTRACT,
        version: CONTRACT_VERSION,
        implementation: { name: "panel-admin-api", version: env.GIT_SHA || "unknown" },
        brands: [{ origin: String(origin || "").toLowerCase() }],
        capabilities: [...CAPABILITIES]
    };
}
