"use client";
// "Follow MFR on social media" on the Referrals page (Dec 2026). The member opens one of MFR's pages, follows it, and
// sends the handle they follow with and a screenshot (POST /api/v1/follow-social/verify). The MFR team checks it in
// MADP's Social follows screen (or /admin/socials); approving adds the page's points once. Each page shows the
// member's own status from GET /api/v1/socials.
import React from "react";
import { api } from "@/util";
import Icon from "../icons.jsx";
import { Reveal } from "../ui.jsx";
import { play } from "../sound";

const LABEL = { pending: "Waiting for a check", approved: "Verified · points added", rejected: "Not verified · send again" };
const TYPES = ["image/jpeg", "image/png", "image/webp"];

function Row({ page, onSent }) {
  const [open, setOpen] = React.useState(false);
  const [handle, setHandle] = React.useState("");
  const [file, setFile] = React.useState(null);
  const [state, setState] = React.useState({ phase: "idle", msg: "" });
  const done = page.status === "approved" || page.status === "pending";
  async function send(e) {
    e.preventDefault();
    if (!handle.trim()) return setState({ phase: "error", msg: "Please enter the username or profile link you follow us with." });
    if (!file || !TYPES.includes(file.type)) return setState({ phase: "error", msg: "Please attach a JPG, PNG or WebP screenshot." });
    if (file.size > 5 * 1024 * 1024) return setState({ phase: "error", msg: "The screenshot is too large. Please keep it under 5 MB." });
    setState({ phase: "sending", msg: "" });
    const fd = new FormData();
    fd.append("platform", page.platform);
    fd.append("socialId", handle.trim());
    fd.append("screenshot", file);
    const r = await api.post("/api/v1/follow-social/verify", fd);
    if (r && r.status === "success") {
      setState({ phase: "done", msg: r.message || "Sent for verification." });
      setOpen(false);
      play("complete");
      onSent();
    } else {
      setState({ phase: "error", msg: r?.message || "Something went wrong. Please try again." });
      play("error");
    }
  }
  return (
    <li className="sf-row">
      <div className="sf-head">
        <span className="sf-dot" style={{ background: page.iconspecs?.color || "#888" }} aria-hidden="true" />
        <b>{page.platform}</b>
        <small>+{page.points} points</small>
        {page.status ? <small className={`sf-st sf-${page.status}`}>{LABEL[page.status] || page.status}</small> : null}
        <span className="sf-actions">
          <a className="h-btn" href={page.url} target="_blank" rel="noopener noreferrer"><Icon name="link" size={16} /> Follow</a>
          {!done ? <button type="button" className="h-btn h-btn-primary" onClick={() => setOpen((o) => !o)}>I follow · verify</button> : null}
        </span>
      </div>
      {open ? (
        <form className="sf-form" onSubmit={send}>
          <label>Your {page.platform} username or profile link
            <input value={handle} maxLength={200} onChange={(e) => setHandle(e.target.value)} placeholder="@yourname" />
          </label>
          <label>Screenshot showing you follow us
            <input type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => setFile(e.target.files?.[0] || null)} />
          </label>
          <button type="submit" className="h-btn h-btn-primary" disabled={state.phase === "sending"}>{state.phase === "sending" ? "Sending…" : "Send for verification"}</button>
        </form>
      ) : null}
      {state.msg ? <p className={`sf-msg ${state.phase === "error" ? "sf-err" : ""}`} role="status">{state.msg}</p> : null}
    </li>
  );
}

export function SocialFollowCard() {
  const [pages, setPages] = React.useState(null);
  const load = React.useCallback(() => {
    api.get("/api/v1/socials").then((r) => setPages(r?.status === "success" && Array.isArray(r.data) ? r.data.filter((p) => p.isActive !== false && p.url) : []));
  }, []);
  React.useEffect(load, [load]);
  if (!pages || !pages.length) return null;
  return (
    <Reveal className="sf-card">
      <section aria-labelledby="sf-title">
        <h2 className="k-title" id="sf-title"><Icon name="users" size={18} /> Follow us and earn</h2>
        <p className="sf-sub">Follow MyFrequentRewards on social media, then send us your username and a screenshot. Once our team checks it, the points are added to your balance.</p>
        <ul className="sf-list">{pages.map((p) => <Row key={p._id || p.platform} page={p} onSent={load} />)}</ul>
      </section>
      <style>{`
        .sf-card{margin:16px 0;padding:18px;border-radius:16px;background:var(--surface,#fff);box-shadow:0 1px 3px rgba(0,0,0,.08)}
        .sf-sub{margin:4px 0 12px;opacity:.8;font-size:14px}
        .sf-list{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:10px}
        .sf-row{border:1px solid rgba(0,0,0,.08);border-radius:12px;padding:10px 12px}
        .sf-head{display:flex;flex-wrap:wrap;align-items:center;gap:8px}
        .sf-dot{width:10px;height:10px;border-radius:50%}
        .sf-st{padding:2px 8px;border-radius:999px;background:rgba(0,0,0,.06)}
        .sf-approved{background:#e6f6ee;color:#11734b}.sf-rejected{background:#fdecec;color:#a32020}.sf-pending{background:#fff4e0;color:#8a5a00}
        .sf-actions{margin-left:auto;display:flex;gap:6px;flex-wrap:wrap}
        .sf-form{display:grid;gap:8px;margin-top:10px}
        .sf-form label{display:grid;gap:4px;font-size:13px}
        .sf-form input[type=text],.sf-form input:not([type]){padding:8px;border-radius:8px;border:1px solid rgba(0,0,0,.15)}
        .sf-msg{margin:8px 0 0;font-size:13px}.sf-err{color:#a32020}
      `}</style>
    </Reveal>
  );
}
