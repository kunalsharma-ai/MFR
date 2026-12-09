"use client";
// "Still need help?" answered by MADP's automated support (backend: /api/v1/helpdesk, api/app/member/helpdesk.js).
// RaiseQuery.jsx shows this only while the help desk is switched on (GET /api/v1/helpdesk/status says enabled);
// otherwise the panel's own support tickets (PUT /api/v1/support) work exactly as before.
//
//   left:  how it works + "My tickets" from MADP (opens a ticket on the right)
//   right: raise a ticket (topic, what it is about, survey or reward request, message, one screenshot)
//          or one ticket: the conversation, the short "which of these?" menu, "Did this solve it?" and replies.
// The browser only talks to this panel's backend, which signs each call to MADP.
import React from "react";
import { api } from "@/util";
import Icon from "../icons.jsx";
import { play } from "../sound";
import { t as tr } from "../strings";
import { relDay } from "../data";

const BASE = "/api/v1/helpdesk";
const MAX_CHARS = 1000;
const MAX_IMAGE = 2 * 1024 * 1024;
const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];
const ok = (r) => r && r.status === "success";
const msgOf = (r, fallback) => (r && r.status === "error" && r.message) || fallback;
// colours and icons for MADP's topic categories (unknown ones get the neutral style)
const LOOK = {
  Points: { icon: "coin", c1: "#f59e0b", c2: "#f97316" },
  Rewards: { icon: "gift", c1: "#ec4899", c2: "#f97316" },
  Surveys: { icon: "surveys", c1: "#2f6bff", c2: "#22c1ee" },
  Profile: { icon: "user", c1: "#7c4dff", c2: "#ff5fa2" },
  Account: { icon: "lock", c1: "#10b981", c2: "#22c1ee" },
};
const lookOf = (category) => LOOK[category] || { icon: "spark", c1: "#64748b", c2: "#ec4899" };
const when = (d) => (d ? relDay(new Date(d), tr) : "");
const stCls = (x) => (x.solved ? "st-resolved" : x.status_label === "Waiting for you" ? "st-waiting" : "st-open");

/** Whether the help desk is on: null while asking, then true or false. */
export function useHelpdesk() {
  const [on, setOn] = React.useState(null);
  React.useEffect(() => {
    let live = true;
    api.get(`${BASE}/status`).then((r) => live && setOn(ok(r) && r.data?.enabled === true)).catch(() => live && setOn(false));
    return () => { live = false; };
  }, []);
  return on;
}

function readImage(file) {
  return new Promise((resolve, reject) => {
    if (!IMAGE_TYPES.includes(file.type)) return reject(new Error("Please choose a JPG, PNG or WebP image."));
    if (file.size > MAX_IMAGE) return reject(new Error("The screenshot must be 2 MB or less."));
    const r = new FileReader();
    r.onload = () => resolve({ name: file.name, type: file.type, data: String(r.result).split(",")[1] || "", preview: String(r.result) });
    r.onerror = () => reject(new Error("The image could not be read."));
    r.readAsDataURL(file);
  });
}

// ---- My tickets (left column) ------------------------------------------------------------------------------------

function DeskMine({ reload, onOpen, onNew }) {
  const [list, setList] = React.useState(null);
  const [error, setError] = React.useState(false);
  const load = React.useCallback(() => {
    setError(false);
    api.get(`${BASE}/tickets`).then((r) => { if (ok(r)) setList(r.data?.tickets || []); else { setError(true); setList([]); } }).catch(() => { setError(true); setList([]); });
  }, []);
  React.useEffect(() => { load(); }, [load, reload]);
  return (
    <section className="hp-mine" aria-labelledby="hp-desk-mine-t">
      <header>
        <h3 className="h-h3" id="hp-desk-mine-t"><Icon name="mail" size={20} /> My tickets</h3>
        <button type="button" className="h-link hp-desk-new" onClick={onNew}><Icon name="plus" size={14} /> New ticket</button>
      </header>
      {list === null ? (
        <p className="hp-mine-empty">Loading…</p>
      ) : error ? (
        <p className="hp-mine-empty">Your tickets could not be loaded right now. <button type="button" className="h-link" onClick={load}>Try again</button></p>
      ) : list.length ? (
        <ul>
          {list.slice(0, 8).map((x) => (
            <li key={x.ticket_no}>
              <a href={`#ticket-${x.ticket_no}`} onClick={(e) => { e.preventDefault(); onOpen(x.ticket_no); }}>
                <span className={`hp-st ${stCls(x)}`}>{x.status_label}</span>
                <span className="hp-mine-s">
                  <b>{x.subject || "Support ticket"}</b>
                  <small>#{x.ticket_no}{x.updated_at ? ` · ${when(x.updated_at)}` : ""}{x.unread ? ` · ${x.unread} new` : ""}</small>
                </span>
                <Icon name="chevron" size={16} />
              </a>
            </li>
          ))}
        </ul>
      ) : (
        <p className="hp-mine-empty">No tickets yet. Most answers arrive within a minute.</p>
      )}
    </section>
  );
}

// ---- Help Centre answers that may already help -------------------------------------------------------------------

function DeskAnswers({ topic }) {
  const [items, setItems] = React.useState([]);
  const [open, setOpen] = React.useState(null);
  const [voted, setVoted] = React.useState({});
  React.useEffect(() => {
    let live = true;
    api.get(`${BASE}/faq?${new URLSearchParams({ topic })}`).then((r) => live && setItems(ok(r) ? (r.data?.articles || []).slice(0, 3) : [])).catch(() => {});
    return () => { live = false; };
  }, [topic]);
  if (!items.length) return null;
  const toggle = (a) => {
    const next = open === a.id ? null : a.id;
    setOpen(next);
    if (next) api.post(`${BASE}/faq/${a.id}/view`, {}).catch(() => {});
  };
  const vote = (id, helpful) => { setVoted((v) => ({ ...v, [id]: true })); api.post(`${BASE}/faq/${id}/feedback`, { helpful }).catch(() => {}); };
  return (
    <div className="hp-desk-faq">
      <small>These answers may already help:</small>
      {items.map((a) => (
        <div key={a.id} className={`hp-faq ${open === a.id ? "is-open" : ""}`}>
          <h3>
            <button type="button" aria-expanded={open === a.id} aria-controls={`hp-desk-a-${a.id}`} onClick={() => toggle(a)}>
              <span className="hp-faq-q">{a.title}</span>
              <span className="hp-faq-chev" aria-hidden="true"><Icon name="plus" size={18} /></span>
            </button>
          </h3>
          <div className="hp-faq-a" id={`hp-desk-a-${a.id}`} role="region" hidden={open !== a.id}>
            <div className="hp-ans"><p style={{ whiteSpace: "pre-line" }}>{a.body}</p></div>
            <p className="hp-desk-vote">
              {voted[a.id] ? "Thanks for telling us." : (
                <>Did this help? <button type="button" className="h-link" onClick={() => vote(a.id, true)}>Yes</button> <button type="button" className="h-link" onClick={() => vote(a.id, false)}>No</button></>
              )}
            </p>
          </div>
        </div>
      ))}
    </div>
  );
}

// ---- Raise a ticket ----------------------------------------------------------------------------------------------

function DeskNew({ askTopic, onDone }) {
  const [meta, setMeta] = React.useState(null);
  const [pick, setPick] = React.useState({ surveys: [], redemptions: [] });
  const [category, setCategory] = React.useState("");
  const [sub, setSub] = React.useState("");
  const [ref, setRef] = React.useState("");
  const [message, setMessage] = React.useState("");
  const [image, setImage] = React.useState(null);
  const [website, setWebsite] = React.useState("");
  const [err, setErr] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const idem = React.useRef(typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : `t-${Date.now()}-${Math.random().toString(36).slice(2)}`);
  React.useEffect(() => {
    api.get(`${BASE}/topics`).then((r) => (ok(r) ? setMeta(r.data) : setErr(msgOf(r, "The help desk is not available right now.")))).catch(() => setErr("The help desk is not available right now."));
    api.get(`${BASE}/pickers`).then((r) => ok(r) && setPick({ surveys: r.data?.surveys || [], redemptions: r.data?.redemptions || [] })).catch(() => {});
  }, []);
  // "?ask=rewards" from a Help Centre answer: preselect the matching MADP topic when there is one
  React.useEffect(() => {
    if (!askTopic || !meta?.topics) return;
    const hit = meta.topics.find((x) => x.category.toLowerCase() === String(askTopic).toLowerCase() || x.category.toLowerCase().startsWith(String(askTopic).toLowerCase().slice(0, 4)));
    if (hit) { setCategory(hit.category); setSub(""); }
  }, [askTopic, meta]);

  const topic = meta?.topics?.find((x) => x.category === category);
  const wantsSurvey = Boolean(meta?.pickers?.survey?.includes(category));
  const wantsRedemption = Boolean(meta?.pickers?.redemption?.includes(category));
  const options = wantsSurvey ? pick.surveys : wantsRedemption ? pick.redemptions : [];
  const ready = category && sub && !(sub === "Other" && !message.trim()) && !busy;

  async function submit(e) {
    e.preventDefault();
    if (!ready) return;
    setBusy(true);
    setErr("");
    try {
      const body = {
        category,
        sub_category: sub,
        survey_ref: wantsSurvey ? ref || null : null,
        redemption_ref: wantsRedemption ? ref || null : null,
        message: message.trim() || null,
        attachment: image ? { name: image.name, type: image.type, data: image.data } : null,
        website,
      };
      const r = await api.post(`${BASE}/tickets`, body, { headers: { "Idempotency-Key": idem.current } });
      if (ok(r) && r.data?.ticket_no) { play("complete"); onDone(r.data.ticket_no); }
      else setErr(msgOf(r, "The ticket could not be sent. Please try again."));
    } catch {
      setErr("The ticket could not be sent. Please try again.");
    }
    setBusy(false);
  }

  if (!meta) return err ? <p className="st-err" role="alert">{err}</p> : <p className="hp-desk-wait">Loading…</p>;
  return (
    <form className="hp-form" onSubmit={submit} noValidate>
      <fieldset>
        <legend>What is it about? <i aria-hidden="true">*</i></legend>
        <div className="hp-chips" role="radiogroup" aria-label="What is it about?">
          {meta.topics.map((x) => {
            const l = lookOf(x.category);
            return (
              <button key={x.category} type="button" role="radio" aria-checked={category === x.category} className={`hp-chip ${category === x.category ? "on" : ""}`} style={{ "--c1": l.c1, "--c2": l.c2 }} onClick={() => { setCategory(x.category); setSub(""); setRef(""); play("tap"); }}>
                <Icon name={l.icon} size={16} /> {x.category}
              </button>
            );
          })}
        </div>
      </fieldset>
      {topic ? (
        <fieldset>
          <legend>Which of these fits best? <i aria-hidden="true">*</i></legend>
          <div className="hp-chips" role="radiogroup" aria-label="Which of these fits best?">
            {topic.sub_categories.map((s) => (
              <button key={s.sub_category} type="button" role="radio" aria-checked={sub === s.sub_category} className={`hp-chip ${sub === s.sub_category ? "on" : ""} ${s.sub_category === "Other" ? "is-other" : ""}`} style={{ "--c1": lookOf(category).c1, "--c2": lookOf(category).c2 }} onClick={() => { setSub(s.sub_category); play("tap"); }}>
                {s.label}
              </button>
            ))}
          </div>
        </fieldset>
      ) : null}
      {topic ? <DeskAnswers topic={category.toLowerCase()} /> : null}
      {sub && (wantsSurvey || wantsRedemption) && options.length ? (
        <label className="hp-field">
          <span>{wantsSurvey ? "Which survey? (optional)" : "Which reward request? (optional)"}</span>
          <select value={ref} onChange={(e) => setRef(e.target.value)}>
            <option value="">{wantsSurvey ? "Not about one survey" : "Not about one request"}</option>
            {options.map((o) => <option key={o.ref} value={o.ref}>{o.label}{o.at ? ` · ${when(o.at)}` : ""}</option>)}
          </select>
        </label>
      ) : null}
      {sub ? (
        <>
          <label className="hp-field">
            <span>Tell us what happened{sub === "Other" ? <> <i aria-hidden="true">*</i></> : " (optional)"}</span>
            <textarea value={message} rows={4} maxLength={MAX_CHARS} onChange={(e) => setMessage(e.target.value.slice(0, MAX_CHARS))} placeholder="A few words help us answer faster." />
            <small className="hp-count">{message.length} / {MAX_CHARS}</small>
          </label>
          {/* left empty by people; filled in only by bots */}
          <input type="text" name="website" value={website} onChange={(e) => setWebsite(e.target.value)} tabIndex={-1} autoComplete="off" aria-hidden="true" className="hp-desk-hp" />
          <div className="hp-attach">
            {image ? (
              <span className="hp-thumb">
                <img src={image.preview} alt="Your screenshot" />
                <button type="button" aria-label="Remove the screenshot" onClick={() => setImage(null)}><Icon name="close" size={14} /></button>
              </span>
            ) : null}
            <label className="h-btn h-btn-ghost hp-attach-btn">
              <Icon name="camera" size={18} /> {image ? "Replace screenshot" : "Add a screenshot"}
              <input type="file" accept={IMAGE_TYPES.join(",")} className="h-sr" onChange={async (e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (!f) return;
                try { setImage(await readImage(f)); setErr(""); } catch (x) { setErr(x.message); }
              }} />
            </label>
            <small>One JPG, PNG or WebP image, up to 2 MB.</small>
          </div>
        </>
      ) : null}
      {err ? <p className="st-err" role="alert">{err}</p> : null}
      <div className="hp-form-end">
        <button type="submit" className="h-btn h-btn-primary h-btn-lg" disabled={!ready}>
          <Icon name="send" size={18} /> {busy ? "Sending…" : "Send"}
        </button>
      </div>
    </form>
  );
}

// ---- One ticket --------------------------------------------------------------------------------------------------

function Screenshot({ no, id }) {
  const [src, setSrc] = React.useState(null);
  React.useEffect(() => {
    let url;
    const token = typeof window !== "undefined" ? localStorage.getItem("token") : null;
    fetch(`${BASE}/tickets/${encodeURIComponent(no)}/attachments/${encodeURIComponent(id)}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} })
      .then((r) => (r.ok ? r.blob() : null))
      .then((b) => { if (b) { url = URL.createObjectURL(b); setSrc(url); } })
      .catch(() => {});
    return () => url && URL.revokeObjectURL(url);
  }, [no, id]);
  return src ? <img className="hp-desk-shot" src={src} alt="Your screenshot" /> : null;
}

export function DeskTicket({ no, fresh, onBack, onChanged }) {
  const [x, setX] = React.useState(null);
  const [err, setErr] = React.useState("");
  const [text, setText] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [about, setAbout] = React.useState("");
  const [thanks, setThanks] = React.useState(false);
  const load = React.useCallback(() => {
    api.get(`${BASE}/tickets/${encodeURIComponent(no)}`).then((r) => (ok(r) ? setX(r.data) : setErr(msgOf(r, "This ticket could not be opened.")))).catch(() => setErr("This ticket could not be opened."));
  }, [no]);
  React.useEffect(() => {
    load();
    if (!fresh) return undefined;
    // a new ticket is usually answered within seconds: look again a few times
    const timers = [4000, 10000, 25000].map((ms) => setTimeout(load, ms));
    return () => timers.forEach(clearTimeout);
  }, [load, fresh]);
  async function post(path, body) {
    setBusy(true);
    setErr("");
    let good = false;
    try {
      const r = await api.post(`${BASE}/tickets/${encodeURIComponent(no)}/${path}`, body);
      good = ok(r);
      if (good) { load(); onChanged?.(); } else setErr(msgOf(r, "That did not work. Please try again."));
    } catch {
      setErr("That did not work. Please try again.");
    }
    setBusy(false);
    return good;
  }
  const back = <button type="button" className="h-link hp-desk-back" onClick={onBack}><span className="hp-desk-flip" aria-hidden="true"><Icon name="arrow" size={14} /></span> New ticket</button>;
  if (!x) return <div className="hp-desk-ticket">{back}{err ? <p className="st-err" role="alert">{err}</p> : <p className="hp-desk-wait">Loading…</p>}</div>;
  const c = x.clarify_options;
  const canReply = !x.solved || x.can_reopen;
  return (
    <div className="hp-desk-ticket" id={`ticket-${x.ticket_no}`}>
      <div className="hp-desk-head">
        {back}
        <span className={`hp-st ${stCls(x)}`}>{x.status_label}</span>
      </div>
      <h3 className="h-h2">Ticket {x.ticket_no}</h3>
      {fresh && x.messages.length <= 1 ? <p className="hp-note" role="status"><Icon name="check" size={16} /> <span>Thanks, we have your ticket {x.ticket_no}. Most answers arrive here within a minute.</span></p> : null}
      <ol className="hp-desk-msgs">
        {x.messages.map((m) => (
          <li key={m.id} className={m.from === "member" ? "me" : "team"}>
            <span className="hp-desk-who" aria-hidden="true"><Icon name={m.from === "member" ? "user" : "support"} size={16} /></span>
            <div>
              <b>{m.from === "member" ? "You" : m.author}</b> <small>{when(m.created_at)}</small>
              <p>{m.body}</p>
              {m.attachment ? <Screenshot no={x.ticket_no} id={m.attachment.id} /> : null}
            </div>
          </li>
        ))}
      </ol>
      {err ? <p className="st-err" role="alert">{err}</p> : null}
      {c?.kind === "intents" ? (
        <div className="hp-desk-ask">
          <b>Which of these is closest?</b>
          <div className="hp-chips">
            {c.options.map((o) => <button key={o.code} type="button" className="hp-chip" disabled={busy} onClick={() => post("clarify", { intent_code: o.code })}>{o.label}</button>)}
            <button type="button" className="hp-chip is-other" disabled={busy} onClick={() => post("clarify", { intent_code: "OTHER" })}>Something else</button>
          </div>
        </div>
      ) : null}
      {c?.kind === "followup" ? (
        <div className="hp-desk-ask">
          <b>What is it about?</b>
          <div className="hp-chips" role="radiogroup" aria-label="What is it about?">
            {c.about.map((o) => <button key={o.code} type="button" role="radio" aria-checked={about === o.code} className={`hp-chip ${about === o.code ? "on" : ""}`} onClick={() => setAbout(o.code)}>{o.label}</button>)}
          </div>
          {about ? (
            <>
              <b>Did it happen in the last 7 days?</b>
              <div className="hp-chips">
                {c.recent.map((o) => <button key={o.code} type="button" className="hp-chip" disabled={busy} onClick={() => post("clarify", { intent_code: "OTHER", about, recent: o.code === "yes" })}>{o.label}</button>)}
              </div>
            </>
          ) : null}
        </div>
      ) : null}
      {x.show_feedback ? (
        <div className="hp-desk-ask hp-desk-solved">
          <b>Did this solve your problem?</b>
          <div className="hp-chips">
            <button type="button" className="hp-chip" disabled={busy} onClick={async () => { if (await post("feedback", { solved: true })) { setThanks(true); play("complete"); } }}><Icon name="check" size={16} /> Yes</button>
            <button type="button" className="hp-chip" disabled={busy} onClick={() => post("feedback", { solved: false })}>No</button>
          </div>
        </div>
      ) : null}
      {thanks ? <p className="hp-note" role="status"><Icon name="heart" size={16} /> <span>Thanks for telling us.</span></p> : null}
      {canReply ? (
        <form className="hp-desk-reply" onSubmit={async (e) => { e.preventDefault(); if (text.trim() && (await post("messages", { message: text.trim() }))) setText(""); }}>
          <label className="hp-field">
            <span className="h-sr">Your reply</span>
            <textarea rows={2} value={text} maxLength={MAX_CHARS} onChange={(e) => setText(e.target.value.slice(0, MAX_CHARS))} placeholder={x.solved ? "Still need help? Reply to reopen this ticket." : "Write a reply…"} />
          </label>
          <button type="submit" className="h-btn h-btn-primary" disabled={busy || !text.trim()}><Icon name="send" size={16} /> {busy ? "Sending…" : "Send"}</button>
        </form>
      ) : <p className="hp-note"><Icon name="clock" size={16} /> <span>This ticket is closed. If you still need help, please raise a new ticket.</span></p>}
    </div>
  );
}

// ---- the section -------------------------------------------------------------------------------------------------

export default function HelpDeskRaise({ askTopic, onAskTopicUsed, type }) {
  const [view, setView] = React.useState({ no: null, fresh: false });
  const [reload, setReload] = React.useState(0);
  const [ask, setAsk] = React.useState(null);
  const rightRef = React.useRef(null);
  React.useEffect(() => {
    if (!askTopic) return;
    setAsk(askTopic === "other" ? null : askTopic);
    setView({ no: null, fresh: false });
    onAskTopicUsed?.();
  }, [askTopic]); // eslint-disable-line react-hooks/exhaustive-deps
  const open = (no, fresh = false) => {
    setView({ no, fresh });
    if (fresh) setReload((n) => n + 1);
    setTimeout(() => rightRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" }), 50);
  };
  return (
    <section className="hp-raise" id="raise" aria-labelledby="hp-raise-t">
      <div className="hp-raise-l">
        <span className="hp-raise-badge" aria-hidden="true"><Icon name="support" size={34} /></span>
        <p className="h-eyebrow">{tr("hp.raiseEyebrow")}</p>
        <h2 className="h-h2" id="hp-raise-t">{tr(type === "teen" ? "hp.raiseTitleTeen" : "hp.raiseTitle")}</h2>
        <p className="h-sub">Pick a topic and send it. Most answers arrive here within a minute, and our team takes over when a person is needed.</p>
        <ol className="hp-how">
          <li><span>1</span> Choose what it is about</li>
          <li><span>2</span> Add a few words or a screenshot</li>
          <li><span>3</span> Read the answer in My tickets</li>
        </ol>
        <DeskMine reload={reload} onOpen={(no) => open(no)} onNew={() => setView({ no: null, fresh: false })} />
      </div>
      <div className="hp-raise-r" ref={rightRef}>
        {view.no ? (
          <DeskTicket key={view.no} no={view.no} fresh={view.fresh} onBack={() => setView({ no: null, fresh: false })} onChanged={() => setReload((n) => n + 1)} />
        ) : (
          <DeskNew askTopic={ask} onDone={(no) => open(no, true)} />
        )}
        {type === "teen" ? <p className="hp-note"><Icon name="shield" size={16} /> <span>{tr("hp.teenNote")}</span></p> : null}
      </div>
    </section>
  );
}
