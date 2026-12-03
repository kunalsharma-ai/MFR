# Automated support tickets with MADP

Members raise tickets in the member hub's Help Centre ("Still need help?"). MADP's automated support (rule-based, no
AI) answers most of them in seconds from the member's own data and sends the rest to a person in the MADP console.
MADP side: `docs/SUPPORT_AUTOMATION.md` in kunalsharma-ai/MADP (MADP Panel API Contract 1.6.0).

## What this backend serves

| Who calls | Route | Code |
|---|---|---|
| MADP (signed like every `/api/v1/admin` route) | `GET /api/v1/admin/support/members/:id/snapshot?survey_ref=&redemption_ref=` | `api/app/admin/support.js` (`admin.support.status`) |
| MADP | `POST /api/v1/admin/support/actions` | `api/app/admin/support.js` (`admin.support.actions`) |
| The member's browser (signed-in member) | `/api/v1/helpdesk/*` | `api/app/routes/api/Helpdesk.js`, `api/app/member/helpdesk.js` |

Contract discovery (`GET /api/v1/contract`) now says 1.6.0 and lists both support capabilities.

**Snapshot**: account status, masked e-mail, the available points balance from the engagement ledger and the minimum
redemption, the survey the member picked (status in MADP's words: complete, screened_out, over_quota, incomplete,
invited), what was expected and credited for it, the points hold (validation days), profile completion and owed profile
rewards, the reward request the member picked (requested/processing/approved/sent/rejected), the last 90 days of the
ledger, referrals and the reward catalogue titles.

**Actions** (one at a time, with an idempotency key kept in `SupportAutoAction`; a repeat returns the first result):

| Action | On this panel |
|---|---|
| `CREDIT_POINTS` | Only for a survey with a completion record, and only what is still owed. A ledger `grant` (category `bonus`, key `support:survey:<slug>`), so it can never be paid twice. |
| `CREDIT_BONUS` | Owed profile completion rewards (the same settlement the member area uses), only when the owed total is within MADP's value. |
| `SEND_RESET_LINK` | The console's existing "Reset password" member action. It sends only while the `email_admin_actions` switch is on; otherwise it answers ok:false and a person takes the ticket. |
| `UNSUBSCRIBE_EMAILS` | The existing marketing opt-out (with history). |
| `RESEND_VOUCHER`, `REOPEN_REDEMPTION`, `SEND_FRESH_SURVEY_LINK`, `SEND_CHANGE_CONTACT_LINK`, `RESEND_OTP` | No such feature for the console here: answers `{ ok: false, detail }` and MADP hands the ticket to a person. |

## Switching the help desk on

The member's browser never calls MADP. This backend calls MADP's Ticket API, signed with the panel's ticket key. Set in
the API's server environment (never in the repository):

```
MADP_SUPPORT_URL=https://<MADP address>     # no path
MADP_SUPPORT_KEY=<Support settings -> Panel ticket keys in MADP, shown once>
MADP_SUPPORT_PANEL=mfr                      # this panel's code in MADP
```

Without `MADP_SUPPORT_URL` and `MADP_SUPPORT_KEY` nothing changes: the Help Centre's "Still need help?" keeps the
panel's own tickets (`/api/v1/support`) and the Support pages stay as they are. With them, "Still need help?" shows
Raise a ticket (MADP's topics, the member's recent surveys and reward requests, one screenshot), My tickets and the
conversation with "Did this solve it?" (`web/.../member/hub/help/HelpDesk.jsx`).

Tests: `api/tests/madp.support.test.mjs` (`npm test -- madp.support`; needs MongoDB; MADP is a local fake that checks
the signature).
