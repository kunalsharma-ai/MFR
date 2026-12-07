"use client";
// Support tickets in the member hub's look (issue #201, Dec 2026). The old MUI screens (tabs, data table, the admin
// ticket page reused for members) are replaced; the API is the same:
//   /member/support               TicketsPage: the member's own tickets (GET /api/v1/support/mine), filter by status;
//                                 a new query is raised in the Help centre (/member/help#raise), as before
//   /member/support/open?ticket=  TicketPage: the ticket (GET /api/v1/support/:id), the conversation
//                                 (GET /api/v1/support/:id/reply) and a reply box (PUT /api/v1/support/:id/reply).
//                                 A member can reply; only the support team changes a ticket's status.
import React from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/util";
import Icon from "./icons.jsx";
import { t } from "./strings";
import { Hero, LoadingBlock, ErrorState, EmptyState, StatusChip } from "./ui.jsx";
import { useMyQueries } from "./help/data";
import { relDay } from "./data";
import { locale } from "./prefs";
import { play } from "./sound";
import "./tickets.css";

const MAX_IMG = 5 * 1024 * 1024;
const DONE = ["resolved", "closed"];
const stateOf = (s) => (DONE.includes(s) ? "done" : s === "pending" ? "pending" : "progress");
const statusLabel = (s) => { const k = `hp.status.${s}`; const v = t(k); if (v !== k) return v; const w = String(s || "").replace(/[-_]+/g, " ").trim(); return w.charAt(0).toUpperCase() + w.slice(1); };
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const toHtml = (txt) => txt.trim().split(/\n{2,}/).map((p) => `<p>${esc(p).replace(/\n/g, "<br>")}</p>`).join("");

// Ticket text is HTML written by the member or the support team: show it without scripts, frames or event handlers.
function clean(html) {
  if (typeof window === "undefined" || !html) return "";
  const doc = new DOMParser().parseFromString(String(html), "text/html");
  doc.querySelectorAll("script, style, iframe, object, embed, form, input, button, link, meta").forEach((n) => n.remove());
  doc.body.querySelectorAll("*").forEach((el) => {
    [...el.attributes].forEach((a) => {
      const n = a.name.toLowerCase();
      if (n.startsWith("on") || n === "style" || ((n === "href" || n === "src") && /^\s*javascript:/i.test(a.value))) el.removeAttribute(a.name);
    });
    if (el.tagName === "A") { el.setAttribute("target", "_blank"); el.setAttribute("rel", "noopener noreferrer"); }
  });
  return doc.body.innerHTML;
}
function Html({ html, className }) {
  const [out, setOut] = React.useState("");
  React.useEffect(() => setOut(clean(html)), [html]);
  return <div className={className} dangerouslySetInnerHTML={{ __html: out }} />;
}
const fileName = (u) => { try { return decodeURIComponent(String(u).split("?")[0].split("/").pop()); } catch { return String(u).split("/").pop(); } };
const isImg = (u) => /\.(png|jpe?g|webp|gif)(\?|$)/i.test(String(u));
function Files({ list }) {
  if (!Array.isArray(list) || !list.length) return null;
  return (
    <ul className="tk-files" aria-label={t("tix.files")}>
      {list.map((u) => (
        <li key={u}>
          <a href={u} target="_blank" rel="noopener noreferrer">
            {isImg(u) ? <img src={u} alt="" loading="lazy" /> : <Icon name="layers" size={18} />}
            <span>{fileName(u)}</span>
          </a>
        </li>
      ))}
    </ul>
  );
}
const when = (d) => (d ? new Date(d).toLocaleString(locale(), { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "");

// ---- the list ----
export function TicketsPage() {
  const q = useMyQueries();
  const [tab, setTab] = React.useState("all");
  const all = q.data || [];
  const open = all.filter((x) => !DONE.includes(x.status));
  const closed = all.filter((x) => DONE.includes(x.status));
  const shown = tab === "open" ? open : tab === "closed" ? closed : all;
  return (
    <div className="pg pg-tickets">
      <Hero
        kind="help"
        id="tk-title"
        crumbs={[{ label: t("nav.dashboard"), href: "/member/dashboard" }, { label: t("nav.help"), href: "/member/help" }, { label: t("tix.title") }]}
        eyebrow={t("nav.support")}
        title={t("tix.title")}
        sub={q.data ? t("tix.sub", { a: open.length, b: closed.length }) : t("c.loading")}
        actions={<Link href="/member/help#raise" className="h-btn h-btn-primary"><Icon name="send" size={16} /> {t("tix.new")}</Link>}
      />
      <section className="tk-card" aria-labelledby="tk-list-t">
        <header className="tk-head">
          <h2 className="k-title" id="tk-list-t"><Icon name="inbox" size={18} /> {t("tix.mine")}</h2>
          <div className="tk-tabs" role="tablist" aria-label={t("tix.mine")}>
            {[["all", "msg.all", all.length], ["open", "tix.open", open.length], ["closed", "tix.closed", closed.length]].map(([k, l, n]) => (
              <button key={k} type="button" role="tab" aria-selected={tab === k} className={tab === k ? "on" : ""} onClick={() => setTab(k)}>{t(l)} <b>{n}</b></button>
            ))}
          </div>
        </header>
        {q.isLoading ? <LoadingBlock lines={4} h={220} /> : q.isError ? <ErrorState text={t("hp.mineError")} onRetry={() => q.refetch()} /> : !shown.length ? (
          <EmptyState kind="activity" title={all.length ? t("tix.noneHere") : t("hp.mineEmpty")} text={t("tix.emptyText")} action={<Link href="/member/help#raise" className="h-btn h-btn-soft">{t("tix.new")}</Link>} />
        ) : (
          <ul className="tk-rows">
            {shown.map((x, i) => (
              <li key={x.id} style={{ "--i": i }}>
                <Link href={`/member/support/open?ticket=${encodeURIComponent(x.id)}`} className="tk-row">
                  <span className={`tk-ic st-${stateOf(x.status)}`} aria-hidden="true"><Icon name={DONE.includes(x.status) ? "check" : "help"} size={18} /></span>
                  <span className="tk-tx">
                    <b>{x.subject || t("hp.noSubject")}</b>
                    <small>#{x.no}{x.at ? ` · ${relDay(x.at, t)}` : ""}</small>
                  </span>
                  <StatusChip state={stateOf(x.status)} label={statusLabel(x.status)} />
                  <Icon name="chevron" size={16} className="tk-go" />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

// ---- one ticket ----
export function TicketPage() {
  const id = useSearchParams()?.get("ticket") || "";
  const qc = useQueryClient();
  const ticket = useQuery({
    queryKey: ["hub", "ticket", id],
    enabled: Boolean(id),
    queryFn: async () => {
      const r = await api.get(`/api/v1/support/${encodeURIComponent(id)}`);
      if (!r || r.status === "error" || !r.data) throw new Error(r?.message || "error");
      return r.data;
    },
  });
  const thread = useQuery({
    queryKey: ["hub", "ticket", id, "replies"],
    enabled: Boolean(id) && ticket.isSuccess,
    queryFn: async () => {
      const r = await api.get(`/api/v1/support/${encodeURIComponent(id)}/reply`);
      if (!r || r.status === "error") throw new Error(r?.message || "error");
      // the API sends the newest first; a conversation reads oldest first
      return (Array.isArray(r.data) ? r.data : []).slice().sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
    },
  });
  const tk = ticket.data;
  const status = String(tk?.status || "new").toLowerCase();
  const closed = DONE.includes(status);
  const back = <Link href="/member/support" className="tk-back"><Icon name="arrow" size={16} /> {t("tix.back")}</Link>;
  if (!id) return <div className="pg pg-ticket">{back}<EmptyState kind="activity" title={t("tix.notFound")} action={<Link href="/member/support" className="h-btn h-btn-soft">{t("tix.mine")}</Link>} /></div>;
  if (ticket.isLoading) return <div className="pg pg-ticket">{back}<LoadingBlock lines={6} h={320} /></div>;
  if (ticket.isError || !tk) return <div className="pg pg-ticket">{back}<ErrorState text={t("tix.loadFail")} onRetry={() => ticket.refetch()} /></div>;
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["hub", "ticket", id] });
    qc.invalidateQueries({ queryKey: ["hub", "help", "queries"] });
  };
  return (
    <div className="pg pg-ticket">
      {back}
      <section className="tk-card tk-top" aria-labelledby="tk-subject">
        <div className="tk-top-row">
          <span className="tk-no">{t("tix.ticket")} #{tk.ticketNo || String(tk._id).slice(-6).toUpperCase()}</span>
          <StatusChip state={stateOf(status)} label={statusLabel(status)} />
        </div>
        <h1 className="tk-subject" id="tk-subject">{tk.subject || t("hp.noSubject")}</h1>
        <p className="tk-meta"><Icon name="calendar" size={14} /> {t("tix.raised", { d: when(tk.createdAt) })}</p>
      </section>

      <section className="tk-card" aria-labelledby="tk-conv-t">
        <h2 className="k-title" id="tk-conv-t"><Icon name="mail" size={18} /> {t("tix.conversation")}</h2>
        <ol className="tk-thread">
          <li className="tk-msg me">
            <div className="tk-bubble">
              <p className="tk-who"><b>{t("tix.you")}</b> <time>{when(tk.createdAt)}</time></p>
              <Html className="tk-body" html={tk.description} />
              <Files list={tk.attachments} />
            </div>
          </li>
          {thread.isLoading ? <li className="tk-msg"><LoadingBlock lines={2} h={80} /></li> : null}
          {(thread.data || []).map((m) => {
            const mine = m.author?.kind === "member";
            const agent = m.author?.kind === "agent";
            return (
              <li key={m._id} className={`tk-msg ${mine ? "me" : "them"}`}>
                <div className="tk-bubble">
                  <p className="tk-who"><b>{mine ? t("tix.you") : agent ? (m.author?.name || t("tix.team")) : t("tix.reply")}</b> <time>{when(m.createdAt)}</time></p>
                  <Html className="tk-body" html={m.message} />
                  <Files list={m.attachments} />
                </div>
              </li>
            );
          })}
          {thread.isSuccess && !thread.data.length ? <li className="tk-wait"><Icon name="hourglass" size={16} /> {t("tix.waiting")}</li> : null}
          {thread.isError ? <li className="tk-wait"><Icon name="alert" size={16} /> {t("tix.repliesFail")} <button type="button" className="h-link" onClick={() => thread.refetch()}>{t("c.retry")}</button></li> : null}
        </ol>
      </section>

      {closed ? (
        <section className="tk-card tk-closed">
          <p><Icon name="check" size={18} /> {t("tix.closedNote")}</p>
          <Link href="/member/help#raise" className="h-btn h-btn-soft">{t("tix.new")}</Link>
        </section>
      ) : <ReplyBox ticket={tk} onSent={refresh} />}
    </div>
  );
}

function ReplyBox({ ticket, onSent }) {
  const [text, setText] = React.useState("");
  const [file, setFile] = React.useState(null);
  const [phase, setPhase] = React.useState("idle"); // idle | sending | sent | error
  const [msg, setMsg] = React.useState("");
  const input = React.useRef(null);
  function pick(e) {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f) return;
    if (!/^image\/(jpeg|png|webp)$/.test(f.type)) { setMsg(t("tix.imgType")); setPhase("error"); return; }
    if (f.size > MAX_IMG) { setMsg(t("tix.imgSize")); setPhase("error"); return; }
    setFile(f);
    setMsg("");
    setPhase("idle");
  }
  async function send(e) {
    e.preventDefault();
    if (!text.trim() || phase === "sending") return;
    setPhase("sending");
    setMsg("");
    try {
      const attachments = [];
      if (file) {
        const fd = new FormData();
        fd.append("file", file);
        const up = await api.post("/api/v1/upload/image", fd);
        const url = up?.file?.url;
        if (up?.status !== "success" || !url) throw new Error(t("hp.imgFail"));
        attachments.push(url);
      }
      const r = await api.put(`/api/v1/support/${encodeURIComponent(ticket._id)}/reply`, { message: toHtml(text), attachments });
      if (!r || r.status === "error") throw new Error(r?.message || t("tix.sendFail"));
      setText("");
      setFile(null);
      setPhase("sent");
      play("complete");
      onSent?.();
    } catch (err) {
      setPhase("error");
      setMsg(err?.message || t("tix.sendFail"));
      play("error");
    }
  }
  return (
    <form className="tk-card tk-reply" onSubmit={send} aria-labelledby="tk-reply-t">
      <h2 className="k-title" id="tk-reply-t"><Icon name="send" size={18} /> {t("tix.replyTitle")}</h2>
      <label className="tk-label" htmlFor="tk-text">{t("tix.message")}</label>
      <textarea id="tk-text" rows={5} maxLength={5000} value={text} onChange={(e) => { setText(e.target.value); if (phase === "sent") setPhase("idle"); }} placeholder={t("tix.placeholder")} />
      <div className="tk-reply-row">
        <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={pick} />
        {file ? (
          <span className="tk-file-on"><Icon name="camera" size={16} /> {file.name} <button type="button" className="h-icon-btn" aria-label={t("av.remove")} onClick={() => setFile(null)}><Icon name="close" size={14} /></button></span>
        ) : <button type="button" className="h-btn h-btn-ghost" onClick={() => input.current?.click()}><Icon name="camera" size={16} /> {t("tix.attach")}</button>}
        <button type="submit" className="h-btn h-btn-primary" disabled={!text.trim() || phase === "sending"}><Icon name="send" size={16} /> {phase === "sending" ? t("tix.sending") : t("tix.send")}</button>
      </div>
      {phase === "sent" ? <p className="tk-ok" role="status"><Icon name="check" size={16} /> {t("tix.sent")}</p> : null}
      {phase === "error" && msg ? <p className="tk-err" role="alert">{msg}</p> : null}
    </form>
  );
}
