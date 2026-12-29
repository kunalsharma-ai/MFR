"use client";
// SampConnect in the member area: the page that opens it, and the first notice. MADP decides who sees it; this only
// shows the answer of GET /api/v1/me/connect. The same file is used by the T2O, MFR and MHO sites. Each site passes its own
// `site`: { name, state(), act({ action, section? }), go(), home() } - state and act throw an Error with words for the
// member (and its `code`) when the server refuses.
import React from "react";

const SECTION = /^[a-z-]{2,20}$/;
const PREPARING_EVERY = 30; // seconds between two looks while the account is being made

const Svg = ({ d, size = 20 }) => (
  <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false"><path d={d} /></svg>
);
const ICON = {
  expand: "M8 3H3v5M16 3h5v5M8 21H3v-5M16 21h5v-5",
  shrink: "M3 8h5V3M21 8h-5V3M3 16h5v5M21 16h-5v5",
  back: "M15 5l-7 7 7 7",
};
/** The SampConnect logo, for the menu, the page and the notice. The words beside it name it. */
export const ConnectLogo = ({ size = 24, className }) => (
  <svg className={className} viewBox="0 0 120 120" width={size} height={size} aria-hidden="true" focusable="false">
    <rect width="120" height="120" rx="34" fill="#fff" />
    <g transform="translate(15 15) scale(.75)" fill="none">
      <path className="cnx-l-bubble" d="M60 12C90 12 108 30 108 54C108 78 90 94 62 94C56 94 50 93 45 91L22 104L29 85C18 77 12 66 12 54C12 30 30 12 60 12Z" fill="#0f6b4f" />
      <path className="cnx-l-s" d="M73 38C69 31 49 30 47 40C45 50 75 49 73 61C71 72 51 72 46 65" pathLength="100" stroke="#fff" strokeWidth="11" strokeLinecap="round" />
      <circle className="cnx-l-dot" cx="92" cy="24" r="10" fill="#f5b83d" stroke="#fff" strokeWidth="3" />
    </g>
  </svg>
);
/** The logo with people in orbit around it. Decoration only. */
const Orbit = () => (
  <span className="cnx-orbit" aria-hidden="true">
    <i className="cnx-ring" /><i className="cnx-ring is-two" />
    <b className="cnx-core"><ConnectLogo size={76} /></b>
    {["#f5b83d", "#22c55e", "#0ea5a0", "#f97316", "#8fe0b6"].map((c, i) => <i key={c} className="cnx-sat" style={{ "--i": i, "--c": c }} />)}
  </span>
);

/* ------------------------------------------------------------------------- what the menu, page and notice know */
let known = { member: null, data: null, error: false, unread: 0 };
const listeners = new Set();
const tellAll = () => listeners.forEach((f) => f({}));
function read(site, member) {
  const mine = { member, data: null, error: false, unread: 0 };
  known = mine;
  return site.state()
    .then((data) => { mine.data = data; })
    .catch(() => { mine.error = true; }) // the menu simply stays without SampConnect
    .finally(() => { if (known === mine) tellAll(); });
}
const learn = (data) => { known.data = data; tellAll(); };

/** { show, teen, state, notice, guardian, unread, ready, error } for this member; show is false until it is known. */
export function useConnectState(site, member) {
  const [, redraw] = React.useState({});
  React.useEffect(() => {
    listeners.add(redraw);
    if (member && known.member !== member) read(site, member);
    else if (known.data || known.error) redraw({}); // it may have come between the first drawing and now
    return () => { listeners.delete(redraw); };
  }, [member]); // eslint-disable-line react-hooks/exhaustive-deps
  const mine = known.member === member ? known : {};
  return { show: false, ...mine.data, unread: mine.unread || 0, error: Boolean(mine.error), ready: Boolean(mine.data || mine.error) };
}

/* ------------------------------------------------------------------------------------------------ the page */
const wantedSection = () => {
  const s = new URLSearchParams(window.location.search).get("s") || "";
  return SECTION.test(s) ? s : undefined;
};
/** One line saying that something can't be opened, why, and what can be done. */
const Card = ({ title, children }) => (
  <section className="cnx cnx-card" aria-live="polite"><Orbit /><div><h1>{title}</h1>{children}</div></section>
);

export function ConnectPage({ site, member }) {
  const s = useConnectState(site, member);
  if (!s.ready) return <Card title="Opening SampConnect"><p>One moment, please.</p></Card>;
  if (s.error) return <Card title="SampConnect can't be opened right now"><p>Please check your internet connection and try again.</p><button type="button" className="cnx-btn" onClick={() => read(site, member)}>Try again</button></Card>;
  if (!s.show) return <Card title="SampConnect isn't open for you yet"><p>It will appear in your menu as soon as it is.</p><button type="button" className="cnx-btn" onClick={site.home}>Back to dashboard</button></Card>;
  if (s.state === "guardian") return <Guardian site={site} s={s} />;
  return <Frame site={site} />;
}

function Guardian({ site, s }) {
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState("");
  const g = s.guardian || {};
  const ask = () => {
    setBusy(true); setError("");
    site.act({ action: "ask" }).then(learn).catch((e) => setError(e.message)).finally(() => setBusy(false));
  };
  let words;
  if (g.declined) words = <p>Your parent or guardian said no for now. They can change this with the link in our e-mail.</p>;
  else if (g.canAsk) words = <p>{g.askedAt ? "We have asked, and there is no answer yet. You can send the e-mail once more." : "Games against the computer and posts from our team are waiting for you. First your parent or guardian needs to say yes."} We write to {g.to}.</p>;
  else if (g.askedAt) words = <p>We have asked your parent or guardian at {g.to}. SampConnect opens a few minutes after they say yes.</p>;
  else words = <p>Your parent or guardian needs to say yes first. We can't ask them yet. Please come back later.</p>;
  return (
    <Card title={g.declined ? "SampConnect is closed for now" : "Ask your parent or guardian"}>
      {words}
      {error && <p className="cnx-error" role="alert">{error}</p>}
      {g.canAsk && <button type="button" className="cnx-btn" disabled={busy} onClick={ask}>{busy ? "Sending the e-mail…" : g.askedAt ? "Ask once more" : "Ask them now"}</button>}
    </Card>
  );
}

function Frame({ site }) {
  const [at, setAt] = React.useState({ step: "asking" });
  const [wide, setWide] = React.useState(false);
  const frame = React.useRef(null);
  const again = React.useRef([]);
  const alive = React.useRef(true);

  const open = React.useCallback((section) => {
    setAt((a) => ({ ...a, step: "asking" }));
    site.act({ action: "open", section })
      .then(({ url }) => { if (alive.current) setAt({ step: "loading", url, origin: new URL(url).origin }); })
      .catch((e) => { if (alive.current) setAt({ step: "failed", code: e.code, message: e.message }); });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  React.useEffect(() => { alive.current = true; open(wantedSection()); return () => { alive.current = false; }; }, [open]);

  React.useEffect(() => {
    const hear = (e) => {
      if (!at.origin || e.origin !== at.origin || e.source !== frame.current?.contentWindow) return;
      if (e.data?.type === "connect:unread") { known.unread = Math.max(0, Math.floor(Number(e.data.count)) || 0); tellAll(); }
      if (e.data?.type === "connect:expired") {
        // its session ended: open it again, but never in a circle
        const now = Date.now();
        again.current = [...again.current.filter((x) => now - x < 120_000), now];
        if (again.current.length > 3) setAt({ step: "failed", message: "SampConnect closed itself. Please open it again." });
        else open();
      }
    };
    window.addEventListener("message", hear);
    return () => window.removeEventListener("message", hear);
  }, [at.origin, open]);

  // the account of a new member is made by MADP within minutes: look again by itself
  const preparing = at.step === "failed" && at.code === "preparing";
  React.useEffect(() => {
    if (!preparing) return undefined;
    const timer = setTimeout(() => open(wantedSection()), PREPARING_EVERY * 1000);
    return () => clearTimeout(timer);
  }, [preparing, at, open]);
  React.useEffect(() => {
    if (!wide) return undefined;
    const onKey = (e) => { if (e.key === "Escape") setWide(false); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [wide]);

  // On a phone, and in full screen, the page lies over the dashboard. The browser's top layer does that whatever the
  // dashboard's own layers are, and moves nothing, so SampConnect is not loaded again.
  const shell = React.useRef(null);
  const failed = at.step === "failed";
  React.useEffect(() => {
    const phone = window.matchMedia("(max-width: 760px)");
    const lay = () => {
      const el = shell.current;
      if (!el?.showPopover) return; // an older browser: position: fixed alone
      const over = wide || phone.matches, is = el.matches(":popover-open");
      if (over && !is) el.showPopover();
      if (!over && is) el.hidePopover();
    };
    lay();
    phone.addEventListener("change", lay);
    return () => phone.removeEventListener("change", lay);
  }, [wide, failed]);

  if (failed) return (
    <Card title={preparing ? "Your space is almost ready" : "SampConnect can't be opened right now"}>
      <p>{at.message}</p>
      {!["closed", "suspended"].includes(at.code) && <button type="button" className="cnx-btn" onClick={() => open(wantedSection())}>Try again</button>}
    </Card>
  );
  return (
    <section ref={shell} popover="manual" className={`cnx cnx-page${wide ? " is-wide" : ""}`} aria-label="SampConnect">
      <div className="cnx-bar">
        <button type="button" className="cnx-back" onClick={site.home}><Svg d={ICON.back} size={18} />{site.name}</button>
        <button type="button" className="cnx-size" aria-pressed={wide} onClick={() => setWide(!wide)}><Svg d={wide ? ICON.shrink : ICON.expand} size={16} />{wide ? "Smaller" : "Full screen"}</button>
      </div>
      <div className="cnx-stage">
        {at.step !== "shown" && <div className="cnx-wait" role="status"><Orbit /><p>Opening SampConnect…</p></div>}
        {at.url && at.step !== "asking" && (
          <iframe key={at.url} ref={frame} className="cnx-frame" title="SampConnect" src={at.url} referrerPolicy="no-referrer" allow="clipboard-write; fullscreen; web-share 'none'; camera 'none'; microphone 'none'; geolocation 'none'" onLoad={() => setAt((a) => (a.step === "loading" ? { ...a, step: "shown" } : a))} />
        )}
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------------------------------------ the first notice */
/** Tells an adult about SampConnect once, with a way to say no. It counts as given only after it was really on the screen. */
export function ConnectNotice({ site, member, quiet }) {
  const { notice } = useConnectState(site, member);
  const [open, setOpen] = React.useState(false);
  const [busy, setBusy] = React.useState("");
  const [error, setError] = React.useState("");
  const card = React.useRef(null);
  const wanted = Boolean(notice) && !quiet;
  React.useEffect(() => {
    if (!wanted) { setOpen(false); return undefined; }
    let timer;
    const show = () => {
      // another dialog is open (a tour, the profile reminder, the rewards pop-up): wait until it is closed
      if (document.hidden || document.querySelector('[aria-modal="true"]')) { timer = setTimeout(show, 1500); return; }
      setOpen(true);
      timer = setTimeout(() => { site.act({ action: "seen" }).catch(() => {}); }, 3000);
    };
    timer = setTimeout(show, 2500);
    return () => clearTimeout(timer);
  }, [wanted]); // eslint-disable-line react-hooks/exhaustive-deps
  React.useEffect(() => {
    if (!open) return undefined;
    const before = document.activeElement;
    card.current?.querySelector(".cnx-btn")?.focus({ preventScroll: true });
    const onKey = (e) => {
      if (e.key === "Escape") { setOpen(false); return; } // not an answer: it comes back on the next visit
      if (e.key !== "Tab") return;
      const all = [...(card.current?.querySelectorAll("button, a") || [])]; // the focus stays inside the dialog
      const edge = e.shiftKey ? all[0] : all[all.length - 1];
      if (document.activeElement === edge || !card.current?.contains(document.activeElement)) {
        e.preventDefault();
        (e.shiftKey ? all[all.length - 1] : all[0])?.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("keydown", onKey); before?.focus?.(); };
  }, [open]);
  if (!open || !notice) return null;

  const answer = (action, then) => {
    setBusy(action); setError("");
    site.act({ action })
      .then((data) => { setOpen(false); learn(data); then?.(); })
      .catch((e) => setError(e.message))
      .finally(() => setBusy(""));
  };
  return (
    <div className="cnx cnx-pop" role="dialog" aria-modal="true" aria-labelledby="cnx-pop-t" aria-describedby="cnx-pop-m">
      <div className="cnx-pop-card" ref={card}>
        <div className="cnx-pop-art"><Orbit /></div>
        <div className="cnx-pop-body">
          <h2 id="cnx-pop-t">{notice.title}</h2>
          <p id="cnx-pop-m">{notice.message}</p>
          <p className="cnx-small">{notice.days > 0 ? `People on SampConnect can find you after ${notice.days} ${notice.days === 1 ? "day" : "days"}.` : "People on SampConnect can find you from today."} Don't want that? Choose No thanks, now or later in SampConnect's settings. <a href={notice.privacy} target="_blank" rel="noopener">Privacy policy</a></p>
          {error && <p className="cnx-error" role="alert">{error}</p>}
          <div className="cnx-row">
            <button type="button" className="cnx-btn" disabled={Boolean(busy)} onClick={() => answer("ok", site.go)}>Take a look</button>
            <button type="button" className="cnx-btn is-soft" disabled={Boolean(busy)} onClick={() => answer("ok")}>OK</button>
            <button type="button" className="cnx-btn is-soft" disabled={Boolean(busy)} onClick={() => answer("no")}>No thanks</button>
          </div>
        </div>
      </div>
    </div>
  );
}
