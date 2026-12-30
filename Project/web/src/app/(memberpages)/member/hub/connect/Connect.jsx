"use client";
// SampConnect in the member area: the page that opens it, the first notice, the round button and what waits for the bell.
// MADP decides who sees it; this only shows the answer of GET /api/v1/me/connect. The same file is used by the T2O, MFR and MHO
// sites. Each site passes its own `site`: { name, state(), news(fresh?), terms(), push(body), act({ action, section? }),
// go(section?, link?), home(), panel(), goPanel(kind) } - all that ask the server throw an Error with words for the member (and its `code`) when the server refuses.
import React from "react";
import { createPortal } from "react-dom";
import { pushOff, pushOn, pushState } from "./push.js";
import { usePanelNews } from "./PanelNews.jsx";
import { SamTerms } from "./SamTerms.jsx";

const SECTION = /^[a-z-]{2,20}$/;
const LOOKS = [5, 5, 5, 10, 10, 20]; // seconds between two looks while the account is being made; then every 30

const Svg = ({ d, size = 20 }) => (
  <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false"><path d={d} /></svg>
);
const ICON = {
  expand: "M8 3H3v5M16 3h5v5M8 21H3v-5M16 21h5v-5",
  shrink: "M3 8h5V3M21 8h-5V3M3 16h5v5M21 16h-5v5",
  back: "M15 5l-7 7 7 7",
};
/** The SampConnect logo, for the menu, the page and the notice. The words beside it name it. */
const LEFT = "M17 57V59A29 29 0 0 0 75 59V57", RIGHT = "M45 57V59A29 29 0 0 0 103 59V57";
/** Two people linking arms. `tile` puts them on the white tile; `arrive` lets them come in and link arms when they are drawn. */
export function ConnectLogo({ size = 24, className = "", x, y, tile = true, arrive = false }) {
  const id = React.useId().replace(/[^\w-]/g, "");
  const person = (side, d, cx) => (
    <g className={`cnx-l-man is-${side}`}>
      <path className="cnx-l-arms" d={d} pathLength="100" fill="none" stroke={`url(#${side}${id})`} strokeWidth="13" strokeLinecap="round" />
      <circle className="cnx-l-head" cx={cx} cy="31" r="13" fill={`url(#${side}${id})`} />
    </g>
  );
  return (
    <svg x={x} y={y} className={`cnx-logo${arrive ? " is-arriving" : ""} ${className}`} viewBox="0 0 120 120" width={size} height={size} aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id={`left${id}`} gradientUnits="userSpaceOnUse" x1="24" y1="16" x2="62" y2="96"><stop stopColor="#2bdca6" /><stop offset="1" stopColor="#0a8060" /></linearGradient>
        <linearGradient id={`right${id}`} gradientUnits="userSpaceOnUse" x1="52" y1="16" x2="98" y2="92"><stop stopColor="#ffcb52" /><stop offset="1" stopColor="#ff8a2e" /></linearGradient>
      </defs>
      {tile && <rect width="120" height="120" rx="34" fill="#fff" />}
      <g transform={tile ? "translate(12 15.2) scale(.8)" : "translate(0 4)"}>{person("right", RIGHT, 79)}{person("left", LEFT, 41)}</g>
    </svg>
  );
}
/** The logo with people in orbit around it. Decoration only. */
const Orbit = () => (
  <span className="cnx-orbit" aria-hidden="true">
    <i className="cnx-ring" /><i className="cnx-ring is-two" />
    <b className="cnx-core"><ConnectLogo size={76} arrive /></b>
    {["#f5b83d", "#22c55e", "#0ea5a0", "#f97316", "#8fe0b6"].map((c, i) => <i key={c} className="cnx-sat" style={{ "--i": i, "--c": c }} />)}
  </span>
);

/* the scene of the notice and of the opening: people arrive, get connected, and the logo beats in the middle. Decoration only. */
const PEOPLE = [[180, 34, "#f5b83d"], [306, 76, "#38bdf8"], [318, 196, "#f97316"], [236, 266, "#a78bfa"], [108, 262, "#22c55e"], [38, 188, "#f472b6"], [58, 72, "#2dd4bf"]];
const GIFTS = [ // a heart, a message, a star, a game
  [252, 40, "#ef4444", "M0 6C-9 0-7-7-3-7C-1-7 0-5 0-4C0-5 1-7 3-7C7-7 9 0 0 6Z"],
  [336, 132, "#0ea5e9", "M-7-6H7V3H-1L-5 7V3H-7Z"],
  [172, 284, "#eab308", "M0-8L2.4-2.6L8-2L3.8 1.8L5 7.4L0 4.5L-5 7.4L-3.8 1.8L-8-2L-2.4-2.6Z"],
  [22, 128, "#8b5cf6", "M-7-3A3 3 0 0 1-4-6H4A3 3 0 0 1 7-3L8 4A2 2 0 0 1 4 5L3 3H-3L-4 5A2 2 0 0 1-8 4Z"],
];
const Scene = () => (
  <svg className="cnx-scene" viewBox="0 0 360 300" aria-hidden="true" focusable="false">
    <circle className="cnx-halo" cx="180" cy="150" r="62" />
    <circle className="cnx-halo is-two" cx="180" cy="150" r="62" />
    {PEOPLE.map(([x, y], i) => {
      const [nx, ny] = PEOPLE[(i + 1) % PEOPLE.length];
      return (
        <g key={i} style={{ "--i": i }}>
          <path className="cnx-line" pathLength="100" d={`M180 150L${x} ${y}`} />
          <path className="cnx-line is-round" pathLength="100" d={`M${x} ${y}L${nx} ${ny}`} />
          <path className="cnx-spark" pathLength="100" d={`M180 150L${x} ${y}`} />
        </g>
      );
    })}
    {PEOPLE.map(([x, y, c], i) => (
      <g key={i} transform={`translate(${x} ${y})`}>
        <g className="cnx-man" style={{ "--i": i, "--dx": `${(180 - x) * -0.7}px`, "--dy": `${(150 - y) * -0.7}px` }}>
          <circle r="21" fill={c} stroke="#fff" strokeWidth="3" />
          <circle cy="-5" r="6.4" fill="#fff" />
          <path d="M-11.5 13.5A11.6 11.6 0 0 1 11.5 13.5A19.4 19.4 0 0 1-11.5 13.5Z" fill="#fff" />
        </g>
      </g>
    ))}
    {GIFTS.map(([x, y, c, d], i) => (
      <g key={d} transform={`translate(${x} ${y})`}>
        <g className="cnx-gift" style={{ "--i": i }}><circle r="13" fill="#fff" /><path d={d} fill={c} /></g>
      </g>
    ))}
    <g className="cnx-heart"><ConnectLogo size={92} x="134" y="104" arrive /></g>
  </svg>
);

/* ------------------------------------------------------------------------- what the menu, page, notice and bell know */
let known = { member: null, data: null, error: false, unread: 0, news: [] };
const listeners = new Set();
const tellAll = () => listeners.forEach((f) => f({}));
function read(site, member) {
  const mine = { member, data: null, error: false, unread: 0, news: [] };
  known = mine;
  return site.state()
    .then((data) => { mine.data = data; })
    .catch(() => { mine.error = true; }) // the menu simply stays without SampConnect
    .finally(() => { if (known === mine) tellAll(); });
}
const learn = (data) => { known.data = data; tellAll(); };
/** Small things this browser remembers. Without storage (a private window) it simply forgets them. */
export const memory = {
  get(key) { try { return JSON.parse(window.localStorage.getItem(key)) || {}; } catch { return {}; } },
  set(key, value) { try { window.localStorage.setItem(key, JSON.stringify(value)); } catch { /* forgotten */ } },
};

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

/* ------------------------------------------------------------------------------------------------ the bell */
// While SampConnect is closed, the bell of the dashboard says what waits there. This server is asked when the page opens, when
// the member comes back to it, and every 20 seconds while it is in sight. The answer says how many of which kind and who the
// newest one is from, never what somebody wrote.
const NEWS_EVERY = 20_000, NEWS_REST = 15_000;
const many = (n, one, more) => (n === 1 ? `1 ${one}` : `${n > 99 ? "99+" : n} ${more}`);
const NEWS = {
  messages: { section: "messages", words: (n) => many(n, "new message", "new messages"), by: "sent you a message", more: "Open Messages to read and answer." },
  support: { section: "messages", words: (n) => many(n, "answer from the support team", "answers from the support team"), more: "Your question has an answer. Open Messages to read it." },
  requests: { section: "network", words: (n) => many(n, "person wants to connect with you", "people want to connect with you"), by: "wants to connect with you", more: "Say yes and you can write to each other." },
  connected: { section: "network", words: (n) => many(n, "person accepted your request", "people accepted your request"), by: "accepted your request", more: "You are connected. Say hello!" },
  updates: { section: "my-space", words: (n) => many(n, "new update", "new updates"), more: "Games, streaks, celebrations and more." },
  welcome: { section: undefined, words: () => "Meet other members and build your network", more: "SampConnect is new in your dashboard." },
};
let users = 0, newsTimer = null, askedAt = 0;
let seenThere = false; // the member has just been in SampConnect: what came before has been shown there
/** True once after a visit to SampConnect. */
export const wasSeenThere = () => { const was = seenThere; seenThere = false; return was; };
let openHere = null; // set while the page is open: SampConnect itself shows what is new, and opens the section
/** Whether SampConnect is on the screen: it shows by itself what is new. */
export const connectIsOpen = () => Boolean(openHere);
/** Opens SampConnect, at a section or at exactly what a notification was about. */
export function openConnect(site, section, link) {
  if (openHere) openHere(section, link);
  else site.go(section, link || undefined);
}
/** A notification has just come: look now. */
export const lookNow = (site) => { askedAt = 0; askNews(site, true); };
function askNews(site, fresh = false) {
  const mine = known;
  if (openHere || document.hidden || !mine.data?.show || mine.data.state !== "open" || Date.now() - askedAt < NEWS_REST) return;
  askedAt = Date.now();
  site.news(fresh)
    .then((r) => {
      if (known === mine && !openHere) {
        mine.news = Array.isArray(r?.items) ? r.items : [];
        mine.unread = mine.news.find((i) => i.kind === "messages")?.count || 0;
        tellAll();
      }
    })
    .catch(() => {}); // the next look will tell
}
const seenKey = (member) => `sampconnect.seen.${member}`;

/**
 * { items, unread, open(item), read(ids) } for the bell. An item: { id, title, body, text, at, isNew }, newest first.
 * It stays in the bell until it is dealt with in SampConnect, and is new until the member has opened or read it here.
 */
export function useConnectNews(site, member) {
  const s = useConnectState(site, member);
  const [, again] = React.useState(0);
  React.useEffect(() => {
    if (!s.show || s.state !== "open") return undefined;
    const look = () => askNews(site);
    const first = setTimeout(look, 1200);
    if (users++ === 0) newsTimer = setInterval(look, NEWS_EVERY);
    document.addEventListener("visibilitychange", look);
    window.addEventListener("focus", look);
    return () => {
      clearTimeout(first);
      if (--users === 0) clearInterval(newsTimer);
      document.removeEventListener("visibilitychange", look);
      window.removeEventListener("focus", look);
    };
  }, [s.show, s.state, member]); // eslint-disable-line react-hooks/exhaustive-deps

  const seen = member && typeof window !== "undefined" ? memory.get(seenKey(member)) : {};
  const waiting = s.show ? [...(known.member === member ? known.news : []), ...(s.notice ? [{ kind: "welcome", count: 1, at: null }] : [])] : [];
  const items = waiting.filter((i) => NEWS[i.kind]).map((i) => {
    const w = NEWS[i.kind], one = i.count === 1 && i.alert, by = (i.kind === "updates" && one?.text) || w.by;
    const said = one?.name && by ? `${one.name} ${by}` : (i.kind === "updates" && one?.text) || w.words(i.count);
    return { id: `sampconnect-${i.kind}`, kind: i.kind, count: i.count, alert: i.alert || null, alerts: i.alerts, section: w.section, title: i.kind === "welcome" ? "New: SampConnect" : "New notification from SampConnect", body: i.kind === "welcome" ? said : `${said}. ${w.more}`, text: i.kind === "welcome" ? `SampConnect: ${said.toLowerCase()}` : `SampConnect: ${said}`, at: i.at, isNew: i.at ? !(seen[i.kind] >= i.at) : !seen[i.kind] };
  }).sort((a, b) => String(b.at || "").localeCompare(String(a.at || "")));
  const read = (ids) => {
    const now = memory.get(seenKey(member));
    items.filter((i) => ids.includes(i.id)).forEach((i) => { now[i.kind] = i.at || new Date().toISOString(); });
    memory.set(seenKey(member), now);
    again((n) => n + 1);
    tellAll();
  };
  const open = (item) => {
    read([item.id]);
    openConnect(site, item.section, item.alert?.open);
  };
  return { items, unread: items.filter((i) => i.isNew).length, open, read };
}

/* ------------------------------------------------------------------------------------------------ the round button */
const HELLO = ["Say hello to someone new!", "Your network is waiting", "Meet members like you"];
const SAYS = { after: 5000, stays: 6000, again: 60_000, times: 2 };
let said = 0; // the bubble speaks a few times in a visit, not on every page

/**
 * The round button, always at hand. `slot` is the id of an element of the site where its other round buttons are; without one
 * it stands alone in the corner, and the page leaves room for it (connect.css, data-cnx-fab).
 */
export function ConnectButton({ site, member, quiet, slot }) {
  const news = useConnectNews(site, member);
  const { show, notice } = useConnectState(site, member);
  const [place, setPlace] = React.useState(null);
  const [speaks, setSpeaks] = React.useState(false);
  React.useEffect(() => {
    if (!slot || !show) return undefined;
    const find = () => { const el = document.getElementById(slot); if (el) { setPlace(el); clearInterval(timer); } };
    const timer = setInterval(find, 400); // the site draws its buttons a little later
    find();
    return () => clearInterval(timer);
  }, [slot, show]);
  const on = show && !quiet && (!slot || Boolean(place));
  React.useEffect(() => {
    if (!on) { setSpeaks(false); return undefined; }
    let timer;
    const speak = () => {
      if (said >= SAYS.times) return;
      if (document.hidden || document.querySelector('[aria-modal="true"]')) { timer = setTimeout(speak, 3000); return; }
      const phone = window.innerWidth < 760; // there it covers more of the page: once is enough
      said += phone ? SAYS.times : 1;
      setSpeaks(true);
      timer = setTimeout(() => { setSpeaks(false); timer = setTimeout(speak, SAYS.again); }, SAYS.stays);
    };
    timer = setTimeout(speak, SAYS.after);
    const hush = () => setSpeaks(false); // whoever scrolls is reading
    window.addEventListener("scroll", hush, { passive: true, capture: true });
    return () => { clearTimeout(timer); window.removeEventListener("scroll", hush, { capture: true }); };
  }, [on]);
  React.useEffect(() => {
    if (!on || slot) return undefined;
    document.documentElement.setAttribute("data-cnx-fab", "");
    return () => document.documentElement.removeAttribute("data-cnx-fab");
  }, [on, slot]);
  if (!on) return null;

  const waiting = news.items.filter((i) => i.isNew && i.kind !== "welcome");
  const count = Math.min(99, waiting.reduce((n, i) => n + i.count, 0));
  const top = waiting[0];
  const words = top ? top.text.replace("SampConnect: ", "") : HELLO[(said || 1) - 1] || HELLO[0];
  const button = (
    <span className={`cnx-fab${slot ? "" : " is-alone"}${top ? " has-news" : ""}`}>
      <button type="button" className={`cnx-say${speaks ? " is-on" : ""}`} tabIndex={-1} aria-hidden="true" onClick={() => (top ? news.open(top) : site.go())}><b>SampConnect</b>{words}</button>
      <button type="button" className="cnx-round" aria-label={top ? `SampConnect: ${words}` : "Open SampConnect"} onClick={() => (top ? news.open(top) : site.go())}>
        <span className="cnx-wave" aria-hidden="true" />
        <span className="cnx-wave is-two" aria-hidden="true" />
        <span className="cnx-rim" aria-hidden="true" />
        <span className="cnx-face"><ConnectLogo size={48} tile={false} arrive /></span>
        {count > 0 ? <span className="cnx-count" aria-hidden="true">{count}</span> : notice ? <span className="cnx-count is-new" aria-hidden="true">New</span> : null}
      </button>
    </span>
  );
  return place ? createPortal(button, place) : button;
}

/* ------------------------------------------------------------------------------------------------ the page */
/** On a phone SampConnect fills the window and keeps one bar with the way back. */
function usePhone() {
  const [phone, setPhone] = React.useState(false);
  React.useEffect(() => {
    const m = window.matchMedia("(max-width: 760px)"), see = () => setPhone(m.matches);
    see();
    m.addEventListener("change", see);
    return () => m.removeEventListener("change", see);
  }, []);
  return phone;
}
const LINK = /^\/app\?[\w=&%.:-]{0,590}$/;
const wantedSection = () => {
  const s = new URLSearchParams(window.location.search).get("s") || "";
  return SECTION.test(s) ? s : undefined;
};
const wantedLink = () => {
  const o = new URLSearchParams(window.location.search).get("o") || "";
  return LINK.test(o) ? o : undefined;
};
/** One line saying that something can't be opened, why, and what can be done. */
const Card = ({ title, children }) => (
  <section className="cnx cnx-card" aria-live="polite"><Orbit /><div><h1>{title}</h1>{children}</div></section>
);

/** Closed for this member: an old link leads to the dashboard and says nothing about SampConnect. */
function Leave({ site }) {
  React.useEffect(() => { site.home(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}

export function ConnectPage({ site, member }) {
  const s = useConnectState(site, member);
  const [terms] = React.useState(() => new URLSearchParams(window.location.search).get("terms") === "1"); // from the sign-up
  if (terms) return <SamTerms site={site} />;
  if (!s.ready) return <p className="cnx-soon" role="status">One moment, please.</p>;
  if (s.error) return <Card title="SampConnect can't be opened right now"><p>Please check your internet connection and try again.</p><button type="button" className="cnx-btn" onClick={() => read(site, member)}>Try again</button></Card>;
  if (!s.show) return <Leave site={site} />;
  if (s.state === "guardian") return <Guardian site={site} s={s} />;
  return <Frame site={site} member={member} />;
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
  else if (g.canAsk) words = <p>{g.askedAt && !g.newTerms ? "We have asked, and there is no answer yet. You can send the e-mail once more." : g.newTerms ? "The Terms of SampConnect have changed, so your parent or guardian needs to agree once more." : "Games against the computer are waiting for you. First your parent or guardian reads the Terms and says yes."} We send one e-mail to {g.to}.</p>;
  else if (g.askedAt) words = <p>We have asked your parent or guardian at {g.to}. SampConnect opens right after they say yes.</p>;
  else words = <p>Your parent or guardian needs to say yes first. We can't ask them yet. Please come back later.</p>;
  return (
    <Card title={g.declined ? "SampConnect is closed for now" : "Ask your parent or guardian"}>
      {words}
      {error && <p className="cnx-error" role="alert">{error}</p>}
      {g.canAsk && <button type="button" className="cnx-btn" disabled={busy} onClick={ask}>{busy ? "Sending the e-mail…" : g.askedAt ? "Ask once more" : "Ask my parent"}</button>}
    </Card>
  );
}

/* the opening: a scene over the frame until SampConnect says that it is drawn */
const OPENING = ["Opening SampConnect…", "Finding your people…", "Lighting up your network…", "Almost there…"];
let openedBefore = false;
const CURTAIN = { first: 2600, again: 900, leave: 700, patience: 2500 };
function Opening({ leaving }) {
  const [i, setI] = React.useState(0);
  React.useEffect(() => {
    const timer = setInterval(() => setI((n) => Math.min(n + 1, OPENING.length - 1)), 1100);
    return () => clearInterval(timer);
  }, []);
  return (
    <div className={`cnx-wait${leaving ? " is-leaving" : ""}`} role="status">
      <span className="cnx-sr">{OPENING[0]}</span>
      <Scene />
      <b className="cnx-name" aria-hidden="true">{[..."SampConnect"].map((c, n) => <i key={n} style={{ "--i": n }}>{c}</i>)}</b>
      <p key={i} aria-hidden="true">{OPENING[i]}</p>
      <span className="cnx-load" aria-hidden="true" />
    </div>
  );
}

const TITLES = { preparing: "Your space is almost ready", held: "One thing is missing first", closed: "SampConnect isn't open right now", suspended: "Your access is paused", deleted: "Your account is deleted" };
function Frame({ site, member }) {
  const [at, setAt] = React.useState({ step: "asking" });
  const [curtain, setCurtain] = React.useState("on"); // on, leaving, off
  const since = React.useRef(0);
  const liftAt = React.useRef(0);
  const lifting = React.useRef(null);
  const [wide, setWide] = React.useState(false);
  const frame = React.useRef(null);
  const again = React.useRef([]);
  const alive = React.useRef(true);
  const goal = React.useRef(null); // SampConnect's address, once it is drawn
  // new surveys and profiles of the panel, told inside SampConnect too: which kind and how many, only to the frame, once it asks
  const panelNews = usePanelNews(site, member);
  const passing = React.useRef(panelNews);
  passing.current = panelNews;
  const wantsPanel = React.useRef(false);
  const told = JSON.stringify({ type: "connect:panel", on: panelNews.on, panel: panelNews.panel, items: panelNews.items.map(({ kind, count, at, isNew }) => ({ kind, count, at, isNew })) });
  const tellPanel = React.useRef(null);
  tellPanel.current = (to) => { if (wantsPanel.current && to) frame.current?.contentWindow?.postMessage(JSON.parse(told), to); };

  // `quietly`: another look while the account is being made; what is on screen stays
  const open = React.useCallback((section, quietly = false, more = {}) => {
    if (!quietly) setAt((a) => ({ ...a, step: "asking" }));
    clearTimeout(lifting.current);
    goal.current = null;
    wantsPanel.current = false; // the new frame asks again
    since.current = Date.now();
    liftAt.current = 0;
    setCurtain("on");
    site.act({ action: "open", section, ...more })
      .then(({ url }) => { if (alive.current) setAt({ step: "loading", url, origin: new URL(url).origin }); })
      .catch((e) => { if (alive.current) setAt({ step: "failed", code: e.code, message: e.message }); });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  React.useEffect(() => {
    alive.current = true;
    // SampConnect is drawn: it goes there by itself, nothing is loaded again
    openHere = (section, link) => {
      const there = frame.current?.contentWindow, to = goal.current;
      if (link && there && to) there.postMessage({ type: "connect:open", link }, to);
      else open(section, false, link ? { open: link } : {});
    };
    open(wantedSection(), false, { open: wantedLink() });
    return () => {
      alive.current = false;
      clearTimeout(lifting.current);
      openHere = null;
      seenThere = true;
      known.news = []; // what was new has been seen there
      askedAt = 0;
      askNews(site);
    };
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  // The scene is seen at least once in full, shorter the next times. An earlier wish to lift it wins.
  const lift = React.useCallback((wait = 0) => {
    const now = Date.now();
    const when = Math.max(now + wait, since.current + (openedBefore ? CURTAIN.again : CURTAIN.first));
    if (liftAt.current && liftAt.current <= when) return;
    liftAt.current = when;
    clearTimeout(lifting.current);
    lifting.current = setTimeout(() => {
      openedBefore = true;
      setCurtain("leaving");
      lifting.current = setTimeout(() => setCurtain("off"), CURTAIN.leave);
    }, Math.max(0, when - now));
  }, []);

  React.useEffect(() => { tellPanel.current(at.origin); }, [told, at.origin]);

  React.useEffect(() => {
    const hear = (e) => {
      if (!at.origin || e.origin !== at.origin || e.source !== frame.current?.contentWindow) return;
      if (e.data?.type === "connect:ready") { goal.current = at.origin; lift(); }
      // the button for full screen is in SampConnect's own header
      if (e.data?.type === "connect:size") { if (e.data.ask === "toggle") resizing.current?.(); else setOwnButton(e.data.ask === "state"); }
      if (e.data?.type === "connect:notify") {
        // its page of settings: the browser's notifications belong to this address, so they are asked for here
        const say = (state) => frame.current?.contentWindow?.postMessage({ type: "connect:notify", state }, at.origin);
        (e.data.ask === "on" ? pushOn() : e.data.ask === "off" ? pushOff() : pushState()).then(say, () => say("none"));
      }
      if (e.data?.type === "connect:panel") {
        const item = passing.current.items.find((i) => i.kind === e.data.kind);
        if (e.data.ask === "state") { wantsPanel.current = true; tellPanel.current(at.origin); }
        if (e.data.ask === "read") passing.current.read();
        if (e.data.ask === "open" && item) passing.current.open(item);
      }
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
  }, [at.origin, open, lift]);

  // the account of a new member is made by MADP within minutes: look again by itself
  const preparing = at.step === "failed" && at.code === "preparing";
  const looks = React.useRef(0);
  React.useEffect(() => {
    if (at.step === "loading") looks.current = 0;
    if (!preparing) return undefined;
    const timer = setTimeout(() => open(wantedSection(), true), (LOOKS[looks.current++] || 30) * 1000);
    return () => clearTimeout(timer);
  }, [preparing, at, open]);
  // It fills the dashboard's own place. Full screen is the browser's; where there is none (iPhone), and on every phone, it lies
  // over the dashboard: the browser's top layer does that whatever the dashboard's own layers are, and moves nothing, so
  // SampConnect is not loaded again.
  const shell = React.useRef(null);
  const filled = React.useRef(false); // the browser's own full screen is on
  const failed = at.step === "failed";
  React.useEffect(() => {
    const phone = window.matchMedia("(max-width: 760px)");
    const lay = () => {
      const el = shell.current;
      if (!el) return;
      // exactly what is left of the window beside the dashboard's menu and below its header
      const main = el.closest("main");
      if (main && !wide && !phone.matches) {
        const set = (name, px) => el.style.setProperty(name, `${Math.round(px * 100) / 100}px`);
        if (el.matches(":popover-open")) el.hidePopover();
        for (const name of ["--cnx-x", "--cnx-y"]) set(name, 0);
        const all = main.getBoundingClientRect(), own = el.getBoundingClientRect();
        set("--cnx-x", own.left - all.left);
        set("--cnx-y", own.top - all.top);
        set("--cnx-w", main.clientWidth);
        set("--cnx-top", Math.max(0, all.top + window.scrollY));
      }
      if (!el.showPopover) return; // an older browser: position: fixed alone
      const over = (wide && !filled.current) || phone.matches, is = el.matches(":popover-open");
      if (over && !is) el.showPopover();
      if (!over && is) el.hidePopover();
    };
    const left = () => { if (filled.current && !document.fullscreenElement) { filled.current = false; setWide(false); } };
    const esc = (e) => { if (e.key === "Escape" && wide) setWide(false); };
    lay();
    const later = setTimeout(lay, 600); // the header may still be growing
    phone.addEventListener("change", lay);
    window.addEventListener("resize", lay);
    // the dashboard's menu folds or its header grows
    const main = shell.current?.closest("main");
    const watch = main && window.ResizeObserver ? new ResizeObserver(() => lay()) : null;
    if (watch) watch.observe(main);
    document.addEventListener("fullscreenchange", left);
    document.addEventListener("keydown", esc);
    return () => {
      clearTimeout(later);
      phone.removeEventListener("change", lay);
      window.removeEventListener("resize", lay);
      watch?.disconnect();
      document.removeEventListener("fullscreenchange", left);
      document.removeEventListener("keydown", esc);
    };
  }, [wide, failed]);
  const resize = async () => {
    if (wide) {
      if (filled.current) await document.exitFullscreen().catch(() => {});
      filled.current = false;
      setWide(false);
      return;
    }
    try { await shell.current.requestFullscreen(); filled.current = true; } catch { filled.current = false; }
    setWide(true);
  };

  const [ownButton, setOwnButton] = React.useState(false);
  const phone = usePhone();
  const resizing = React.useRef(null);
  resizing.current = resize;
  React.useEffect(() => {
    if (ownButton && at.origin) frame.current?.contentWindow?.postMessage({ type: "connect:size", wide: phone ? null : wide }, at.origin); // a phone keeps the bar with the way back
  }, [ownButton, wide, phone, at.origin]);

  if (failed) return (
    <Card title={TITLES[at.code] || "SampConnect can't be opened right now"}>
      <p>{at.message}</p>
      {preparing && <p className="cnx-dots" role="status"><i /><i /><i /><span className="cnx-sr">Getting it ready</span></p>}
      {at.code === "deleted" && <button type="button" className="cnx-btn" onClick={() => open(undefined, false, { startAgain: true })}>Start again</button>}
      {["closed", "suspended", "held", "deleted"].includes(at.code) ? <button type="button" className={`cnx-btn${at.code === "deleted" ? " is-soft" : ""}`} onClick={site.home}>Back to dashboard</button> : <button type="button" className="cnx-btn" onClick={() => open(wantedSection())}>Try again</button>}
    </Card>
  );
  return (
    <section ref={shell} popover="manual" className={`cnx cnx-page${wide ? " is-wide" : ""}${ownButton ? " has-size" : ""}`} aria-label="SampConnect">
      <div className="cnx-bar">
        <button type="button" className="cnx-back" onClick={site.home}><Svg d={ICON.back} size={18} />{site.name}</button>
        <button type="button" className="cnx-size" data-only-fills={document.fullscreenEnabled ? undefined : ""} onClick={resize} aria-pressed={wide}><Svg d={wide ? ICON.shrink : ICON.expand} size={16} />{wide ? "Exit full screen" : "Full screen"}</button>
      </div>
      <div className="cnx-stage">
        {curtain !== "off" && <Opening leaving={curtain === "leaving"} />}
        {at.url && at.step !== "asking" && (
          <iframe key={at.url} ref={frame} className="cnx-frame" title="SampConnect" src={at.url} referrerPolicy="no-referrer" allow="clipboard-write; fullscreen; web-share 'none'; camera 'none'; microphone 'none'; geolocation 'none'" onLoad={() => { if (at.step === "loading") { setAt((a) => ({ ...a, step: "shown" })); lift(CURTAIN.patience); } }} />
        )}
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------------------------------------ the first notice */
const STAYS = 20; // seconds; any touch or key stops the clock, the mouse on it holds it
const HELLOS = { max: 5, key: (member) => `sampconnect.hello.${member}` }; // once a day, five days at most
const today = () => new Date().toISOString().slice(0, 10);
const GOOD = [
  ["M17 20v-2a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v2M10 10a4 4 0 1 0 0-8a4 4 0 0 0 0 8M19 8v6M22 11h-6", "Build your network"],
  ["M21 12a8 8 0 0 1-11.6 7.1L3 21l1.9-6.4A8 8 0 1 1 21 12Z", "Chat once connected"],
  ["M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0V4ZM7 6H4a3 3 0 0 0 3 4M17 6h3a3 3 0 0 1-3 4", "Games and streaks"],
];
/**
 * Tells an adult about SampConnect, with a way to say no. It closes by itself, which is no answer: it comes back another day
 * and stays in the bell. It counts as given only after it was really on the screen.
 */
export function ConnectNotice({ site, member, quiet }) {
  const { notice } = useConnectState(site, member);
  const [open, setOpen] = React.useState(false);
  const [busy, setBusy] = React.useState("");
  const [error, setError] = React.useState("");
  const [left, setLeft] = React.useState(STAYS); // null: the clock is stopped
  const card = React.useRef(null);
  const held = React.useRef(false);
  const wanted = Boolean(notice) && !quiet;
  React.useEffect(() => {
    if (!wanted) { setOpen(false); return undefined; }
    const shown = memory.get(HELLOS.key(member));
    if (shown.day === today() || shown.n >= HELLOS.max) return undefined;
    let timer;
    const show = () => {
      // another dialog is open (the profile reminder, the rewards pop-up): wait until it is closed
      if (document.hidden || document.querySelector('[aria-modal="true"]')) { timer = setTimeout(show, 1500); return; }
      setLeft(STAYS);
      setOpen(true);
      memory.set(HELLOS.key(member), { day: today(), n: (shown.n || 0) + 1 });
      timer = setTimeout(() => { site.act({ action: "seen" }).catch(() => {}); }, 3000);
    };
    timer = setTimeout(show, 2500);
    return () => clearTimeout(timer);
  }, [wanted]); // eslint-disable-line react-hooks/exhaustive-deps
  const ticking = open && left !== null;
  React.useEffect(() => {
    if (!ticking) return undefined;
    const timer = setInterval(() => { if (!held.current && !document.hidden) setLeft((n) => (n === null ? n : n - 1)); }, 1000);
    return () => clearInterval(timer);
  }, [ticking]);
  React.useEffect(() => { if (open && left !== null && left <= 0) setOpen(false); }, [open, left]);
  React.useEffect(() => {
    if (!open) return undefined;
    const before = document.activeElement;
    card.current?.querySelector(".cnx-btn")?.focus({ preventScroll: true });
    const onKey = (e) => {
      if (e.key === "Escape") { setOpen(false); return; } // not an answer: it comes back another day
      setLeft(null);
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
    setBusy(action); setError(""); setLeft(null);
    site.act({ action })
      .then((data) => { setOpen(false); learn(data); then?.(); })
      .catch((e) => setError(e.message))
      .finally(() => setBusy(""));
  };
  const when = notice.join
    ? "Nobody can find you there until you press Join in SampConnect."
    : `${notice.days > 0 ? `People on SampConnect can find you after ${notice.days} ${notice.days === 1 ? "day" : "days"}.` : "People on SampConnect can find you from today."} Don't want that? Choose No thanks, now or later in SampConnect's settings.`;
  return (
    <div className="cnx cnx-pop" role="dialog" aria-modal="true" aria-labelledby="cnx-pop-t" aria-describedby="cnx-pop-m">
      <div className="cnx-pop-card" ref={card} onPointerEnter={(e) => { held.current = e.pointerType === "mouse"; }} onPointerLeave={() => { held.current = false; }} onPointerDown={() => setLeft(null)}>
        <button type="button" className="cnx-close" aria-label="Close" onClick={() => setOpen(false)}>
          {left !== null && <svg className="cnx-timer" viewBox="0 0 44 44" aria-hidden="true"><circle cx="22" cy="22" r="19" pathLength="100" style={{ strokeDashoffset: 100 - (left / STAYS) * 100 }} /></svg>}
          <Svg d="M6 6l12 12M18 6L6 18" size={18} />
        </button>
        <div className="cnx-pop-art">
          <Scene />
          <span className="cnx-confetti" aria-hidden="true">{Array.from({ length: 16 }, (_, i) => <i key={i} style={{ "--i": i }} />)}</span>
        </div>
        <div className="cnx-pop-body">
          <h2 id="cnx-pop-t">{notice.title}</h2>
          <p id="cnx-pop-m">{notice.message}</p>
          <ul className="cnx-good">{GOOD.map(([d, words], i) => <li key={words} style={{ "--i": i }}><Svg d={d} size={18} />{words}</li>)}</ul>
          <p className="cnx-small">{when} <a href={notice.privacy} target="_blank" rel="noopener">Privacy policy</a></p>
          {error && <p className="cnx-error" role="alert">{error}</p>}
          <div className="cnx-row">
            <button type="button" className="cnx-btn is-main" disabled={Boolean(busy)} onClick={() => answer("ok", () => site.go())}>Take a look</button>
            <button type="button" className="cnx-btn is-soft" disabled={Boolean(busy)} onClick={() => answer("ok")}>OK</button>
            <button type="button" className="cnx-btn is-soft" disabled={Boolean(busy)} onClick={() => answer("no")}>No thanks</button>
          </div>
        </div>
      </div>
    </div>
  );
}
