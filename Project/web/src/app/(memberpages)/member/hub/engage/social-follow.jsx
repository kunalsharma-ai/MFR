"use client";
// "Follow us and earn" on the Referrals page (Dec 2026; issue #222 made it match Turn2Opinion and MyHealthOpinions).
// Same API and logic as T2O's Referrals page: GET /api/v1/socials lists MFR's pages with the member's own status; the
// member opens a page (Like on Facebook, Subscribe on YouTube, Follow on the others), which unlocks Verify; Verify sends
// the handle and a screenshot to POST /api/v1/follow-social/verify. The MFR team checks it in MADP's Social follows
// screen (or /admin/socials); approving adds the page's points once. Teens see XP, everyone else points.
import React from "react";
import { api } from "@/util";
import Icon from "../icons.jsx";
import { Reveal } from "../ui.jsx";
import { t } from "../strings";
import { useHub } from "../store";
import { play } from "../sound";

const TYPES = ["image/jpeg", "image/png", "image/webp"];
const key = (p) => String(p?.platform || "").trim().toLowerCase();

// Brand marks drawn here (the member area loads no icon font): a tile in the network's colour with its glyph.
function Brand({ page }) {
  const k = key(page);
  const color = page.iconspecs?.color || "#64748b";
  if (k === "instagram") {
    return (
      <svg viewBox="0 0 48 48" className="sf-brand" aria-hidden="true">
        <defs><linearGradient id="sf-ig" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stopColor="#FEDA75" /><stop offset=".35" stopColor="#FA7E1E" /><stop offset=".65" stopColor="#D62976" /><stop offset="1" stopColor="#4F5BD5" /></linearGradient></defs>
        <rect width="48" height="48" rx="13" fill="url(#sf-ig)" />
        <rect x="11" y="11" width="26" height="26" rx="8" fill="none" stroke="#fff" strokeWidth="3.2" />
        <circle cx="24" cy="24" r="6.2" fill="none" stroke="#fff" strokeWidth="3.2" />
        <circle cx="31.5" cy="16.5" r="2" fill="#fff" />
      </svg>
    );
  }
  if (k === "youtube") {
    return (
      <svg viewBox="0 0 48 48" className="sf-brand" aria-hidden="true">
        <rect width="48" height="48" rx="13" fill={color} />
        <rect x="8" y="13" width="32" height="22" rx="7" fill="#fff" />
        <path d="M21 18.5v11l9.5-5.5z" fill={color} />
      </svg>
    );
  }
  const glyph = { facebook: "f", linkedin: "in", twitter: "X", x: "X" }[k] || String(page.platform || "?").slice(0, 1).toUpperCase();
  return (
    <svg viewBox="0 0 48 48" className="sf-brand" aria-hidden="true">
      <rect width="48" height="48" rx="13" fill={color} />
      <text x="24" y={k === "facebook" ? 35 : 32} textAnchor="middle" fill="#fff" fontFamily="Arial, Helvetica, sans-serif" fontWeight="800" fontSize={k === "facebook" ? 30 : k === "linkedin" ? 21 : 22}>{glyph}</text>
    </svg>
  );
}

const followLabel = (p) => ({ facebook: "sf.likeOn", youtube: "sf.subscribeOn" }[key(p)] || "sf.followOn");
const verifyLabel = (p) => ({ facebook: "sf.verifyLike", youtube: "sf.verifySub" }[key(p)] || "sf.verifyFollow");

function VerifyForm({ page, unit, onClose, onSent }) {
  const [handle, setHandle] = React.useState("");
  const [file, setFile] = React.useState(null);
  const [state, setState] = React.useState({ phase: "idle", msg: "" });
  async function send(e) {
    e.preventDefault();
    if (!handle.trim()) return setState({ phase: "error", msg: t("sf.needHandle") });
    if (!file || !TYPES.includes(file.type)) return setState({ phase: "error", msg: t("sf.needShot") });
    if (file.size > 5 * 1024 * 1024) return setState({ phase: "error", msg: t("sf.tooBig") });
    setState({ phase: "sending", msg: "" });
    const fd = new FormData();
    fd.append("platform", page.platform);
    fd.append("socialId", handle.trim());
    fd.append("screenshot", file);
    const r = await api.post("/api/v1/follow-social/verify", fd);
    if (r && r.status === "success") {
      play("complete");
      onSent(r.message || t("sf.sent"));
    } else {
      setState({ phase: "error", msg: r?.message || t("c.errorTitle") });
      play("error");
    }
  }
  return (
    <form className="sf-form" onSubmit={send} aria-labelledby="sf-form-title">
      <div className="sf-form-head">
        <Brand page={page} />
        <div>
          <h3 id="sf-form-title">{t("sf.verifyTitle", { p: page.platform })}</h3>
          <p>{t("sf.verifyHint", { p: page.platform, n: page.points, u: unit })}</p>
        </div>
        <button type="button" className="h-icon-btn" onClick={onClose} aria-label={t("c.close")}><Icon name="close" size={16} /></button>
      </div>
      <label><span>{t("sf.handle", { p: page.platform })}</span>
        <input value={handle} maxLength={200} onChange={(e) => setHandle(e.target.value)} placeholder="@yourname" autoFocus />
      </label>
      <label><span>{t("sf.shot")}</span>
        <input type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => setFile(e.target.files?.[0] || null)} />
        <small>{t("sf.shotHint")}</small>
      </label>
      {state.msg ? <p className="sf-err" role="alert">{state.msg}</p> : null}
      <div className="sf-form-actions">
        <button type="submit" className="h-btn h-btn-primary" disabled={state.phase === "sending" || !handle.trim() || !file}>
          <Icon name="check" size={16} /> {state.phase === "sending" ? t("sf.sending") : t("sf.submit")}
        </button>
        <button type="button" className="h-btn h-btn-soft" onClick={onClose} disabled={state.phase === "sending"}>{t("c.cancel")}</button>
      </div>
    </form>
  );
}

function Tile({ page, unit, opened, onOpen, onVerify, active }) {
  const st = page.status || "";
  const done = st === "approved";
  const pending = st === "pending";
  // T2O: Verify stays off until the member has opened the page (or already sent one that was not approved)
  const canVerify = opened || st === "rejected";
  return (
    <li className={`sf-tile ${done ? "is-done" : pending ? "is-pending" : ""} ${active ? "is-active" : ""}`} style={{ "--sf-c": page.iconspecs?.color || "#64748b" }}>
      <Brand page={page} />
      <b className="sf-name">{page.platform}</b>
      <span className="sf-pts">
        {done ? t("sf.awarded", { n: page.points, u: unit }) : pending ? t("sf.pending") : `+${page.points} ${unit}`}
      </span>
      {st === "rejected" ? <small className="sf-note">{t("sf.rejected")}</small> : null}
      <div className="sf-btns">
        <a className="h-btn h-btn-soft" href={page.url} target="_blank" rel="noopener noreferrer" onClick={() => onOpen(page)}>
          <Icon name="link" size={15} /> {t(followLabel(page), { p: page.platform })}
        </a>
        {done ? (
          <span className="sf-state ok"><Icon name="check" size={15} /> {t("sf.claimed")}</span>
        ) : pending ? (
          <span className="sf-state wait"><Icon name="clock" size={15} /> {t("sf.review")}</span>
        ) : (
          <button type="button" className="h-btn h-btn-primary" disabled={!canVerify} onClick={() => onVerify(page)} title={canVerify ? undefined : t("sf.openFirst")}>
            {t(verifyLabel(page))}
          </button>
        )}
      </div>
    </li>
  );
}

export function SocialFollowCard() {
  const hub = useHub();
  const unit = hub?.type === "teen" ? t("hdr.xp") : t("sf.points");
  const [pages, setPages] = React.useState(null);
  const [opened, setOpened] = React.useState(() => new Set());
  const [verify, setVerify] = React.useState(null);
  const [msg, setMsg] = React.useState("");
  const load = React.useCallback(() => {
    api.get("/api/v1/socials").then((r) => setPages(r?.status === "success" && Array.isArray(r.data) ? r.data.filter((p) => p.isActive !== false && p.url) : []));
  }, []);
  React.useEffect(load, [load]);
  if (!pages || !pages.length) return null;
  return (
    <Reveal className="sf-card">
      <section aria-labelledby="sf-title">
        <h2 className="k-title" id="sf-title"><Icon name="users" size={18} /> {t("sf.title")}</h2>
        <p className="sf-sub">{t("sf.intro", { u: unit })}</p>
        <details className="sf-how">
          <summary>{t("sf.how")}</summary>
          <p>{t("sf.howText", { u: unit })}</p>
        </details>
        {msg ? <p className="sf-ok" role="status"><Icon name="check" size={15} /> {msg}</p> : null}
        <ul className="sf-grid">
          {pages.map((p) => (
            <Tile key={p._id || p.platform} page={p} unit={unit} opened={opened.has(key(p))} active={verify && key(verify) === key(p)}
              onOpen={(pg) => setOpened((s) => new Set(s).add(key(pg)))}
              onVerify={(pg) => { setMsg(""); setVerify(pg); }} />
          ))}
        </ul>
        {verify ? <VerifyForm key={key(verify)} page={verify} unit={unit} onClose={() => setVerify(null)} onSent={(m) => { setVerify(null); setMsg(m); load(); }} /> : null}
      </section>
      <style>{`
        .sf-card{margin:16px 0;padding:20px;border-radius:20px;background:var(--card,#fff);border:1px solid var(--card-border,var(--border));box-shadow:var(--shadow-sm,0 1px 3px rgba(0,0,0,.08));color:var(--text)}
        .sf-sub{margin:4px 0 8px;color:var(--muted);font-size:.9rem;line-height:1.55}
        .sf-how{margin:0 0 14px;font-size:.85rem;color:var(--muted)}
        .sf-how summary{cursor:pointer;font-weight:700;color:var(--text);width:max-content}
        .sf-how p{margin:6px 0 0;line-height:1.6;max-width:78ch}
        .sf-grid{list-style:none;margin:0;padding:0;display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,200px),1fr));gap:12px}
        .sf-tile{position:relative;min-width:0;display:flex;flex-direction:column;align-items:center;gap:8px;padding:18px 14px 14px;border-radius:16px;text-align:center;
          background:linear-gradient(180deg,color-mix(in srgb,var(--sf-c) 9%,var(--card-2,var(--card))) 0%,var(--card-2,var(--card)) 70%);
          border:1px solid var(--border-2,var(--border));transition:transform .2s,box-shadow .2s,border-color .2s}
        .sf-tile:hover{transform:translateY(-2px);box-shadow:0 14px 28px -18px color-mix(in srgb,var(--sf-c) 70%,transparent)}
        .sf-tile.is-active{border-color:var(--primary,var(--sf-c));box-shadow:0 0 0 2px color-mix(in srgb,var(--primary,var(--sf-c)) 30%,transparent)}
        .sf-tile.is-done{border-color:color-mix(in srgb,var(--success) 55%,transparent)}
        .sf-tile.is-pending{border-color:color-mix(in srgb,var(--warning) 55%,transparent)}
        .sf-brand{width:48px;height:48px;flex:none;border-radius:13px;box-shadow:0 8px 18px -10px rgba(0,0,0,.45)}
        .sf-name{font-size:.95rem;color:var(--text)}
        .sf-pts{font-size:.85rem;font-weight:800;color:var(--primary,var(--text))}
        .is-done .sf-pts{color:var(--success)}.is-pending .sf-pts{color:var(--warning)}
        .sf-note{font-size:.75rem;color:var(--error)}
        .sf-btns{display:grid;gap:6px;width:100%;margin-top:4px}
        .sf-btns{min-width:0}
        /* issue #227: long labels (Subscribe on YouTube, Verify subscription) wrap inside the tile instead of overflowing */
        .sf-btns .h-btn{width:100%;max-width:100%;min-width:0;box-sizing:border-box;justify-content:center;min-height:36px;height:auto;padding:7px 10px;font-size:.8rem;line-height:1.25;white-space:normal;text-align:center;overflow-wrap:anywhere}
        .sf-btns .h-btn:disabled{opacity:.5;cursor:not-allowed}
        .sf-state{display:flex;align-items:center;justify-content:center;gap:6px;min-height:36px;border-radius:999px;font-size:.8rem;font-weight:700}
        .sf-state.ok{background:color-mix(in srgb,var(--success) 15%,transparent);color:var(--success)}
        .sf-state.wait{background:color-mix(in srgb,var(--warning) 15%,transparent);color:var(--warning)}
        .sf-ok{display:flex;align-items:center;gap:6px;margin:0 0 12px;padding:8px 12px;border-radius:12px;font-size:.85rem;font-weight:600;background:color-mix(in srgb,var(--success) 14%,transparent);color:var(--success)}
        .sf-form{display:grid;gap:12px;margin-top:14px;padding:16px;border-radius:16px;background:var(--card-2,var(--card));border:1px solid var(--border-2,var(--border))}
        .sf-form-head{display:flex;align-items:flex-start;gap:12px}
        .sf-form-head>div{flex:1;min-width:0}
        .sf-form-head h3{margin:0;font-size:1rem;color:var(--text)}
        .sf-form-head p{margin:2px 0 0;font-size:.83rem;color:var(--muted)}
        .sf-form label{display:grid;gap:5px;font-size:.82rem;font-weight:600;color:var(--text)}
        .sf-form label small{font-weight:500;color:var(--muted)}
        .sf-form input{min-height:40px;padding:6px 10px;border-radius:10px;border:1px solid var(--border-2,var(--border));background:var(--card,#fff);color:var(--text);font:500 .88rem var(--font,inherit)}
        .sf-form-actions{display:flex;gap:8px;flex-wrap:wrap}
        .sf-err{margin:0;color:var(--error);font-size:.8rem}
        @media (max-width:520px){.sf-grid{grid-template-columns:repeat(2,minmax(0,1fr))}.sf-card{padding:16px}}
      `}</style>
    </Reveal>
  );
}
