"use client";
// Messages (Dec 2026): a chat with the MFR team next to the member's notices and support tickets.
//   Team chat   GET/POST /api/v1/chat (member/chat.js). The team answers from MADP (admin.chat), so replies show here.
//   Notices     GET /api/v1/alerts (the bell's feed)
//   Tickets     GET /api/v1/support/mine (Help centre tickets; the conversation opens on the Support page)
//   Help desk   GET /api/v1/helpdesk/tickets while MADP's help desk is on: answered by MADP's automation or our team,
//               opened right here with "Did this solve it?" and replies (Kunal, 9 Dec 2026: same on T2O, MFR, MHO)
// Two panes on desktop (inbox + conversation), list then conversation on phones. Each segment has its own look
// (chat/chat.css): Consumer warm studio, Professional navy research desk with gold, Teen neon crew room.
import React from "react";
import Link from "next/link";
import { useQueryClient } from "@tanstack/react-query";
import { useMember } from "@/Context";
import Icon from "./icons.jsx";
import { t } from "./strings";
import { Hero, LoadingBlock, ErrorState, StatusChip } from "./ui.jsx";
import { useAlerts, markAlertRead, NewsletterDialog } from "./Shell.jsx";
import CelebrationCard, { CelebrationMark, isCelebration } from "./CelebrationCard.jsx";
import { usePrefs, motionReduced } from "./prefs";
import { useMyQueries } from "./help/data";
import { memberTypeOf, relDay } from "./data";
import { useChat, useChatSend, markChatRead, loadOlder } from "./chat/data";
import { DeskTicket, useHelpdesk } from "./help/HelpDesk.jsx";
import { api } from "@/util";
import "./help/help.css";
import "./chat/chat.css";

// The Help centre's ticket form (help/RaiseQuery.jsx): MADP's help desk while it is linked, else the panel's own ticket.
const RAISE_HREF = "/member/help?ask=other#raise";

const ticketState = (s) => (["resolved", "closed"].includes(s) ? "done" : s === "pending" ? "pending" : "progress");
const SEG = { consumer: "c", professional: "p", teen: "t" };
// a segment line when there is one, else the shared line
const ts = (key, type, vars) => {
  // "a.b.d" has its segment line at "a.b.d.t"; "a.b" at "a.b.t"
  const k = `${key}.${SEG[type]}`;
  const v = t(k, vars);
  return v === k ? t(key, vars) : v;
};
const TOPIC_ICON = { surveys: "surveys", points: "coin", rewards: "gift", profile: "profile", account: "user", other: "sparkles" };
const hhmm = (d) => (d ? d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "");
const sameDay = (a, b) => a && b && a.toDateString() === b.toDateString();

/** The member's help desk tickets from MADP; empty while the help desk is off. */
function useDeskTickets(on) {
  const [list, setList] = React.useState([]);
  const [n, setN] = React.useState(0);
  React.useEffect(() => {
    if (!on) return undefined;
    let live = true;
    api.get("/api/v1/helpdesk/tickets").then((r) => live && r?.status === "success" && setList(r.data?.tickets || [])).catch(() => {});
    return () => { live = false; };
  }, [on, n]);
  return { list, reload: () => setN((x) => x + 1) };
}
const deskStatus = (x) => (x.solved ? "resolved" : x.status_label === "Waiting for you" ? "pending" : "open");

export default function MessagesPage() {
  const member = useMember();
  const type = memberTypeOf(member);
  const alerts = useAlerts();
  const queries = useMyQueries();
  const chat = useChat();
  const desk = useDeskTickets(useHelpdesk());
  const [tab, setTab] = React.useState("all");
  const [q, setQ] = React.useState("");
  const [sel, setSel] = React.useState("chat");
  const [view, setView] = React.useState("list"); // phones: list or the open conversation
  const [popup, setPopup] = React.useState(null);

  const thread = chat.data?.thread || null;
  const lastMsg = chat.data?.items?.at(-1) || null;
  const unread = thread?.memberUnread || 0;
  const openTickets = (queries.data || []).filter((x) => ticketState(x.status) !== "done").length + desk.list.filter((x) => !x.solved).length;
  const items = [
    ...(alerts.data || []).map((a) => ({ kind: "note", id: `n-${a.id}`, title: isCelebration(a.style) ? a.title : a.subtitle || a.title, from: isCelebration(a.style) ? t("msg.platform") : a.title || t("msg.platform"), text: a.message, at: a.at, a })),
    ...(queries.data || []).map((x) => ({ kind: "ticket", id: `q-${x.id}`, title: x.subject || t("hp.noSubject"), from: t("msg.support"), text: `#${x.no} · ${t(`hp.status.${x.status}`)}`, at: x.at, q: x })),
    ...desk.list.map((x) => ({ kind: "ticket", id: `hd-${x.ticket_no}`, title: x.subject || x.topic || t("hp.noSubject"), from: t("msg.support"), text: `#${x.ticket_no} · ${t(`hp.status.${deskStatus(x)}`)}`, at: x.updated_at ? new Date(x.updated_at) : null, hd: x })),
  ].sort((x, y) => (y.at?.getTime() || 0) - (x.at?.getTime() || 0));
  const needle = q.trim().toLowerCase();
  const match = (s) => !needle || String(s || "").toLowerCase().includes(needle);
  const rows = items.filter((x) => (tab === "all" || tab === x.kind) && (match(x.title) || match(x.text) || match(x.from)));
  const chatShown = (tab === "all" || tab === "chat") && (!needle || (chat.data?.items || []).some((m) => match(m.text)) || match(ts("cx.teamName", type)));
  const cur = sel === "chat" ? null : items.find((x) => x.id === sel) || null;
  const open = (id) => { setSel(id); setView("pane"); };
  // the bell leads here with ?n=<notice id>, also when this page is already on screen
  React.useEffect(() => {
    const go = (id) => { if (id) { setTab("all"); setSel(`n-${id}`); setView("pane"); } };
    go(new URLSearchParams(window.location.search).get("n"));
    const on = (e) => go(e.detail);
    window.addEventListener("hub-open-notice", on);
    return () => window.removeEventListener("hub-open-notice", on);
  }, []);
  // an opened notice is read: MADP's Read count and the bell follow
  const qc = useQueryClient();
  const note = cur?.kind === "note" && !cur.a.read ? cur.a.id : null;
  React.useEffect(() => { if (note && member?._id) markAlertRead(qc, member._id, note); }, [note, member?._id, qc]);

  return (
    <div className={`pg pg-messages cx-page cx-${SEG[type]}`}>
      <Hero
        kind="messages"
        id="msg-title"
        crumbs={[{ label: t("nav.dashboard"), href: "/member/dashboard" }, { label: t("nav.messages") }]}
        eyebrow={t("cx.eyebrow")}
        title={t("cx.title")}
        accent={t("cx.accent")}
        sub={ts("cx.sub", type)}
        actions={<>
          {/* Kunal, 10 Dec 2026: a ticket is raised through the Help centre form, which goes to MADP's help desk while it is
              linked (automation first, then the team's Ticket desk), the same as T2O and MHO. Team chat stays a live chat. */}
          <Link href={RAISE_HREF} className="h-btn h-btn-primary"><Icon name="support" size={16} /> {t("cx.raise")}</Link>
          <button type="button" className="h-btn h-btn-soft" onClick={() => { setTab("all"); open("chat"); setTimeout(() => document.getElementById("cx-input")?.focus(), 60); }}><Icon name="send" size={16} /> {t("msg.new")}</button>
        </>}
        stats={[
          { label: t("cx.stUnread"), value: unread, tone: unread ? "hot" : undefined },
          { label: t("cx.stNotices"), value: alerts.data?.length || 0 },
          { label: t("cx.stTickets"), value: openTickets },
          { label: t("cx.stReply"), value: t("cx.stReplyV") },
        ]}
      />
      <div className="cx" data-view={view}>
        <aside className="cx-inbox" aria-label={t("nav.messages")}>
          <label className="cx-search">
            <Icon name="search" size={16} />
            <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("cx.search")} aria-label={t("cx.search")} />
          </label>
          <div className="cx-chips" role="tablist" aria-label={t("nav.messages")}>
            {[["all", "cx.all", items.length + 1], ["chat", "cx.chat", unread], ["note", "cx.notes", alerts.data?.length || 0], ["ticket", "cx.tickets", (queries.data?.length || 0) + desk.list.length]].map(([k, l, n]) => (
              <button key={k} type="button" role="tab" aria-selected={tab === k} className={tab === k ? "on" : ""} onClick={() => setTab(k)}>
                {t(l)} {n ? <b>{n}</b> : null}
              </button>
            ))}
          </div>
          <ul className="cx-rows">
            {chatShown ? (
              <li>
                <button type="button" className={`cx-row cx-row-chat ${sel === "chat" ? "on" : ""} ${unread ? "is-new" : ""}`} onClick={() => open("chat")}>
                  <TeamBadge type={type} />
                  <span className="cx-tx">
                    <small className="cx-k">{t("cx.pinned")}</small>
                    <b>{ts("cx.teamName", type)}</b>
                    <span className="cx-pv">{lastMsg ? (lastMsg.from === "member" ? t("cx.youWrote", { s: lastMsg.text }) : lastMsg.text) : t("cx.startLine")}</span>
                  </span>
                  <span className="cx-meta">
                    <time>{lastMsg ? relDay(lastMsg.at, t) : ""}</time>
                    {unread ? <span className="cx-badge" aria-label={t("cx.bMessages", { n: unread })}>{unread}</span> : null}
                  </span>
                </button>
              </li>
            ) : null}
            {alerts.isLoading || queries.isLoading ? <li><LoadingBlock lines={3} h={140} /></li> : null}
            {rows.map((m) => (
              <li key={m.id}>
                <button type="button" className={`cx-row mk-${m.kind} ${sel === m.id ? "on" : ""}`} onClick={() => open(m.id)}>
                  {isCelebration(m.a?.style) ? <CelebrationMark style={m.a.style} /> : <span className="cx-ic" aria-hidden="true"><Icon name={m.kind === "ticket" ? "help" : "bell"} size={18} /></span>}
                  <span className="cx-tx">
                    <small className="cx-k">{m.kind === "ticket" ? t("msg.support") : m.from}</small>
                    <b>{m.title}</b>
                    {m.text ? <span className="cx-pv">{m.text}</span> : null}
                  </span>
                  <span className="cx-meta"><time>{relDay(m.at, t)}</time></span>
                </button>
              </li>
            ))}
            {!chatShown && !rows.length && !alerts.isLoading ? <li className="cx-none"><Icon name="inbox" size={26} /><p>{needle ? t("cx.noMatch") : t("cx.empty")}</p>{!needle && tab === "ticket" ? <Link href={RAISE_HREF} className="h-btn h-btn-soft">{t("cx.raise")}</Link> : null}</li> : null}
          </ul>
          {alerts.isError ? <p className="cx-warn" role="status"><Icon name="alert" size={15} /> {t("msg.alertsError")}</p> : null}
        </aside>
        <section className="cx-pane" aria-live="polite">
          <button type="button" className="cx-back" onClick={() => setView("list")}><Icon name="chevron" size={16} /> {t("cx.back")}</button>
          {cur?.hd ? <DeskTicket key={cur.hd.ticket_no} no={cur.hd.ticket_no} onBack={() => { setSel("chat"); setView("list"); }} onChanged={desk.reload} /> : cur ? <Detail key={cur.id} m={cur} type={type} setPopup={setPopup} /> : <ChatWindow chat={chat} type={type} member={member} />}
        </section>
      </div>
      <NewsletterDialog url={popup} onClose={() => setPopup(null)} />
    </div>
  );
}

/* The team's emblem: an MFR monogram on the segment's colours, with a live dot. No people photos. */
function TeamBadge({ type, big = false }) {
  return (
    <span className={`cx-team ${big ? "big" : ""}`} aria-hidden="true">
      <span className="cx-team-m">MFR</span>
      <i className="cx-live" />
    </span>
  );
}

function ChatWindow({ chat, type, member }) {
  const qc = useQueryClient();
  const { send, pending } = useChatSend();
  const [text, setText] = React.useState("");
  const [topic, setTopic] = React.useState("");
  const [busyOlder, setBusyOlder] = React.useState(false);
  const scroller = React.useRef(null);
  const input = React.useRef(null);
  const data = chat.data;
  const max = data?.maxLength || 2000;
  const msgs = [...(data?.items || []), ...pending.filter((p) => !(data?.items || []).some((m) => m.clientId && m.clientId === p.clientId))];
  const thread = data?.thread;
  const lastId = msgs.at(-1)?.id;

  // stay at the newest message
  React.useEffect(() => {
    const el = scroller.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [lastId]);
  // the member has the conversation open: the team's replies are read
  React.useEffect(() => {
    if (thread?.memberUnread > 0 && member?._id && typeof document !== "undefined" && document.visibilityState === "visible") markChatRead(qc, member._id);
  }, [thread?.memberUnread, member?._id, qc]);
  // grow the box with the text, up to 6 lines
  React.useEffect(() => {
    const el = input.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 150)}px`;
  }, [text]);

  const submit = async (e) => {
    e?.preventDefault();
    const v = text.trim();
    if (!v || v.length > max) return;
    setText("");
    await send(v, { topic: topic || undefined });
    setTopic("");
  };
  const pick = (k) => {
    setTopic(k);
    setText(ts(`cx.topicStart.${k}`, type));
    setTimeout(() => { const el = input.current; if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); } }, 30);
  };
  const first = member?.firstname || member?.name?.first || "";
  const status = thread?.status;

  return (
    <div className="cx-chat">
      <header className="cx-head">
        <TeamBadge type={type} big />
        <div className="cx-head-tx">
          <b>{ts("cx.teamName", type)}</b>
          <small><i className="cx-dot" /> {t("cx.teamLine")}</small>
        </div>
        {status ? <span className={`cx-state s-${status}`}>{t(`cx.${status}`)}</span> : null}
      </header>
      <div className="cx-scroll" ref={scroller}>
        {chat.isLoading ? <LoadingBlock lines={4} h={220} /> : chat.isError && !data ? (
          <ErrorState text={t("cx.error")} onRetry={() => chat.refetch()} />
        ) : !msgs.length ? (
          <div className="cx-hello">
            <div className="cx-hello-art" aria-hidden="true"><span className="b1" /><span className="b2" /><span className="b3" /></div>
            <h2>{t("cx.helloH", { name: first }).replace(/ ,/, ",")}</h2>
            <p>{t("cx.helloP")}</p>
            <p className="cx-topics-h">{t("cx.topicsH")}</p>
            <div className="cx-topics">
              {["surveys", "points", "rewards", "profile", "account", "other"].map((k, i) => (
                <button key={k} type="button" className={`cx-topic k-${k} ${topic === k ? "on" : ""}`} style={{ "--i": i }} onClick={() => pick(k)}>
                  <span className="cx-topic-ic"><Icon name={TOPIC_ICON[k]} size={18} /></span>
                  <span><b>{ts(`cx.topic.${k}`, type)}</b><small>{ts(`cx.topic.${k}.d`, type)}</small></span>
                </button>
              ))}
            </div>
          </div>
        ) : (
          <ol className="cx-msgs">
            {data?.more ? (
              <li className="cx-older"><button type="button" disabled={busyOlder} onClick={async () => { setBusyOlder(true); await loadOlder(qc, member?._id); setBusyOlder(false); }}>{t("cx.older")}</button></li>
            ) : null}
            {msgs.map((m, i) => {
              const prev = msgs[i - 1];
              const day = !prev || !sameDay(prev.at, m.at);
              const chain = prev && !day && prev.from === m.from && prev.agent === m.agent;
              return (
                <React.Fragment key={m.id}>
                  {day ? <li className="cx-day"><span>{relDay(m.at, t)}</span></li> : null}
                  <li className={`cx-msg from-${m.from} ${chain ? "chain" : ""} ${m.state ? `st-${m.state}` : ""}`}>
                    {m.from === "team" && !chain ? <span className="cx-who">{m.agent || ts("cx.teamName", type)}</span> : null}
                    <div className="cx-bubble">{m.text}</div>
                    <span className="cx-foot">
                      {m.state === "failed" ? (
                        <button type="button" className="cx-retry" onClick={() => send(m.text, { topic: m.topic, clientId: m.clientId })}><Icon name="refresh" size={13} /> {t("cx.failed")}</button>
                      ) : m.state === "sending" ? t("cx.sending") : (
                        <>
                          <time>{hhmm(m.at)}</time>
                          {m.from === "member" ? <span className={`cx-tick ${m.readAt ? "read" : ""}`}><Icon name="check" size={12} />{m.readAt ? <Icon name="check" size={12} /> : null} {m.readAt ? t("cx.read") : t("cx.delivered")}</span> : null}
                        </>
                      )}
                    </span>
                  </li>
                </React.Fragment>
              );
            })}
          </ol>
        )}
      </div>
      <form className="cx-compose" onSubmit={submit}>
        <p className="cx-safe"><Icon name="shield" size={13} /> {ts("cx.safety", type)}</p>
        <p className="cx-safe cx-raise-tip"><Icon name="support" size={13} /> {t("cx.raiseTip")} <Link href={RAISE_HREF}>{t("cx.raise")}</Link></p>
        <div className="cx-box">
          <textarea
            id="cx-input"
            ref={input}
            rows={1}
            value={text}
            maxLength={max}
            placeholder={t("cx.placeholder")}
            aria-label={t("cx.placeholder")}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) submit(e); }}
          />
          <button type="submit" className="cx-send" disabled={!text.trim()} aria-label={t("cx.send")}><Icon name="send" size={18} /></button>
        </div>
        <p className="cx-hint"><span>{t("cx.hint")}</span>{text.length > max * 0.8 ? <span>{t("cx.count", { n: text.length, max })}</span> : null}</p>
      </form>
    </div>
  );
}

function Detail({ m, type, setPopup }) {
  const still = motionReduced(usePrefs());
  if (m.kind === "ticket") {
    const q = m.q;
    return (
      <article className="cx-detail">
        <p className="cx-d-k">{t("msg.support")} · #{q.no}</p>
        <h2>{m.title}</h2>
        <StatusChip state={ticketState(q.status)} label={t(`hp.status.${q.status}`)} />
        <p className="cx-d-x">{t("msg.ticketText")}</p>
        <Link className="h-btn h-btn-primary" href={`/member/support/open?ticket=${encodeURIComponent(q.id)}`}>{t("msg.openConversation")} <Icon name="arrow" size={16} /></Link>
      </article>
    );
  }
  const a = m.a;
  if (isCelebration(a.style))
    return (
      <div className="cx-detail cx-cele">
        <CelebrationCard brand="mfr" style={a.style} title={a.title} subtitle={a.subtitle} body={a.message} at={a.at} titleId="cx-cele-t"
          logo="/images/logo/mfr-logo.png" brandName="MyFrequentRewards" sign={t("msg.platform")} teen={type === "teen"} still={still}
          action={a.cta ? <Link className="h-btn h-btn-primary" href={a.cta}>{a.ctaLabel || t("c.open")} <Icon name="arrow" size={16} /></Link> : null} />
      </div>
    );
  return (
    <article className="cx-detail">
      <p className="cx-d-k">{m.from}{m.at ? ` · ${m.at.toLocaleString()}` : ""}</p>
      <h2>{m.title}</h2>
      {a.message ? <p className="cx-d-x">{a.message}</p> : null}
      {a.cta ? (a.ctaType === "popup"
        ? <button type="button" className="h-btn h-btn-primary" onClick={() => setPopup(a.cta)}>{t("c.view")} <Icon name="arrow" size={16} /></button>
        : <a className="h-btn h-btn-primary" href={a.cta} target="_blank" rel="noopener noreferrer">{t("c.open")} <Icon name="arrow" size={16} /></a>) : null}
    </article>
  );
}
