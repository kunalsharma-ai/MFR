"use client";
// The SampConnect Terms at sign-up, after the site's own agreement: the page /member/connect/?terms=1. The server decides
// whether they are needed and keeps when the member agreed; the box is never ticked for them. When they are not needed, or can't
// be loaded, the dashboard opens: SampConnect itself asks everybody who has not agreed, before anything else.
// The same file is used by the T2O, MFR and MHO sites.
import React from "react";
import { ConnectLogo } from "./Connect.jsx";

const LOOK = { purpose: "✦", how: "➜", profile: "☺", messages: "✉", "community-posts": "✦", jobs: "⚒", rewards: "★", privacy: "⚿", conduct: "♥", complaints: "⚑" };

export function SamTerms({ site }) {
  const [terms, setTerms] = React.useState(null);
  const [agreed, setAgreed] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState("");
  const layer = React.useRef(null);
  const load = () => site.terms().then((t) => { if (t?.needed) { setTerms(t); setAgreed(false); } else site.home(); }).catch(() => site.home());
  React.useEffect(() => { load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  React.useEffect(() => { try { layer.current?.showPopover?.(); } catch { /* it lies over the page by itself */ } layer.current?.querySelector("h1")?.focus({ preventScroll: true }); }, [Boolean(terms)]); // eslint-disable-line react-hooks/exhaustive-deps
  const go = (e) => {
    e.preventDefault();
    if (!agreed || busy) return;
    setBusy(true); setError("");
    site.act({ action: "terms", version: terms.version, accepted: true })
      .then(() => site.home())
      .catch((x) => { setError(x.message); setBusy(false); if (x.code === "terms_changed") load(); });
  };
  if (!terms) return <div ref={layer} popover="manual" className="cnx cnx-terms" role="status"><p className="cnx-dots"><i /><i /><i /><span className="cnx-sr">One moment, please.</span></p></div>;
  return (
    <div ref={layer} popover="manual" className="cnx cnx-terms">
      <form className="cnx-terms-card" onSubmit={go} aria-labelledby="cnx-terms-t">
        <header>
          <ConnectLogo size={64} arrive />
          <div><small>One last step</small><h1 id="cnx-terms-t" tabIndex={-1}>{terms.title}</h1><p>SampConnect is the network of our members, right inside your dashboard. Please read how it works and what others can see.</p></div>
        </header>
        <div className="cnx-terms-text" tabIndex={0} role="region" aria-label={terms.title}>
          {terms.sections.map((x) => (
            <section key={x.id} className={`is-${x.id}`}>
              <h2><i aria-hidden="true">{LOOK[x.id] || "•"}</i>{x.title}</h2>
              <ul>{x.points.map((p) => <li key={p}>{p}</li>)}</ul>
            </section>
          ))}
        </div>
        <footer>
          <label><input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} /><span>{terms.label}</span></label>
          {error && <p className="cnx-error" role="alert">{error}</p>}
          <div><a href={terms.privacy} target="_blank" rel="noopener">Privacy policy</a><button type="submit" className="cnx-btn" disabled={!agreed || busy}>{busy ? "Saving…" : "Agree and continue"}</button></div>
        </footer>
      </form>
    </div>
  );
}
