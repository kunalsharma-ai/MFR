# Member chat with the team (Messages page) — API for MADP

Members chat with the panel team from **Member area → Messages** (`/member/messages`). The team reads and answers from
the MADP console. Each member has **one conversation per brand**; it never closes for good (a closed one opens again when
the member writes).

Code: `api/app/member/chat.js` (rules), `api/app/admin/chat.js` (MADP side), `api/app/routes/api/Chat.js` (member side),
models `ChatThread` and `ChatMessage`. Tests: `api/tests/member.chat.test.mjs`.

## How MADP calls it

Exactly like every other panel admin route: `https://<brand host>/api/v1/admin/...`, signed with the panel admin secret
(`x-madp-timestamp`, `x-madp-nonce`, `x-madp-origin`, `x-madp-actor`, `x-madp-signature`; see `api/app/admin/auth.js`).
Everything is scoped to the brand in `x-madp-origin`. Contract discovery (`GET /api/v1/contract`) lists the new
capability **`admin.chat`** (contract version unchanged, 1.9.0: the capability is additive). Call these routes only when
discovery lists it.

Answers are `{ "status": "success", "data": ... }`, errors `{ "status": "error", "code", "message" }` with 400/404.

| Route | What it does |
|---|---|
| `GET /api/v1/admin/chat/summary` | `{ unread, open, late, lateHours }` for the console menu badge. `unread` = conversations with member messages the team has not read. `late` = open, member wrote last, no answer for 24 h. |
| `GET /api/v1/admin/chat/threads` | Conversations, newest activity first, 30 a page. Query: `status` (`open` \| `waiting` \| `closed` \| `all`; default open + waiting), `unread=1`, `late=1`, `segment` (`consumer` \| `professional` \| `teen`), `assignedTo` (an e-mail, or `none`), `q` (member name/e-mail or message text), `page`, `full=1` (unmasked e-mail; only for admins with pii.view, MADP logs it). Answer: `{ items, total, page, pageSize, summary }`. |
| `GET /api/v1/admin/chat/threads/:id` | One conversation + its last 50 messages (oldest first) in `conversation`, `more` when older exist. `?before=<message id>` pages back. Opening does **not** mark it read. |
| `GET /api/v1/admin/chat/members/:memberId` | The member's conversation (same shape), or `{ thread: null }`. For the member page in the console. |
| `POST /api/v1/admin/chat/threads/:id/reply` | `{ message, agentName?, clientId?, close? }`. `message` 1–2000 chars, plain text (tags removed). `agentName` is what the member sees above the bubble (default "MFR team"). `clientId` (6–64 chars `[A-Za-z0-9_-]`) makes a retry land once (`duplicate: true`). `close: true` answers and closes. Answer: `{ message, status, duplicate, emailSent, pushSent, emailReason }`. A reply also marks the member's messages read. |
| `POST /api/v1/admin/chat/threads` | Start (or continue) a conversation: `{ memberId, message, agentName?, clientId? }`. |
| `POST /api/v1/admin/chat/threads/:id/read` | The team has read it: member messages get `readAt` (the member sees "Read"), `unread` goes to 0. |
| `POST /api/v1/admin/chat/threads/:id/status` | `{ status: "open" \| "waiting" \| "closed" }` → `{ before, after }`. |
| `PUT /api/v1/admin/chat/threads/:id` | `{ assignedTo?, topic? }`. topic is one of `surveys, points, rewards, profile, account, other` or empty. |
| `GET /api/v1/admin/chat/changes` | Change feed (see below). |

### Objects

Conversation row:
```json
{ "id": "…", "status": "open", "topic": "points", "segment": "consumer", "assignedTo": "", "messages": 4,
  "unread": 2, "memberUnread": 0, "last": { "at": "…", "from": "member", "text": "first 140 chars" }, "late": false,
  "member": { "id": "…", "name": "Priya Sharma", "email": "p***@gmail.com", "segment": "consumer", "country": "india", "status": "active" },
  "createdAt": "…", "updatedAt": "…" }
```
Message: `{ "id", "from": "member" | "team", "text", "agent": "Ravi" | null, "at", "readAt", "clientId" }`.

Status: **open** = the member wrote last (the team owes a reply) · **waiting** = the team answered · **closed** = closed by
the team (the member writing opens it again).

## Change feed (to keep MADP's copy in sync)

`GET /api/v1/admin/chat/changes?kind=messages|threads&cursor=&since=&limit=` (signed), and the same feed for
integrated-app tokens at `GET /api/v1/changes/chat` (like the other `/api/v1/changes/*` feeds, PR #129).
Same paging as the other feeds: `{ items, cursor, more }`; keep `cursor` and send it back; `more` = another page is ready
now; the last 5 seconds are left out so nothing is missed; `limit` up to 1000. A message comes again when it changes
(for example when it is read).

- `kind=messages`: `{ id, thread, member, from, text, agent, readAt, createdAt, updatedAt }`
- `kind=threads`: `{ id, member, status, topic, segment, assignedTo, messages, unread, memberUnread, lastAt, lastFrom, updatedAt }`

Suggested MADP loop: poll `kind=threads` every 15–30 s for the inbox, and `GET /threads/:id` when an agent opens one.

## Member side (the browser, signed-in member only)

`GET /api/v1/chat` (`?before=`), `GET /api/v1/chat/unread` → `{ n }`, `POST /api/v1/chat/messages`
`{ text, topic?, clientId? }` (20 per 10 minutes), `POST /api/v1/chat/read`. The page refreshes every 15 s while open.
An admin "log in as member" session can read the chat but cannot send or mark read.

## Notifications (off by default)

- **E-mail**: switch **`email_chat_reply`** (group email, off). When on, a team reply sends the member one short "you have
  a new reply" e-mail (`mailer/engagement/chat-reply.liquid`), at most one per conversation every 6 hours, never to teens,
  never to members who switched e-mails off. `emailReason` says why one was not sent: `switch_off`, `teen`, `no_email`,
  `member_opted_out`, `recently_emailed`, `send_failed`.
- **Browser push**: only when the brand's existing `push` switch is on and the member allowed it.

## Deploy

Rebuild the API and the web images. Indexes for the two new collections build on start-up. `/api/v1/version` lists
`member-chat` in `fixes` once the new API is live.
