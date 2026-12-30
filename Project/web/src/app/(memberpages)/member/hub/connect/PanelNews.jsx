"use client";
// "New survey" and "new profile" of this panel: for the bell of the dashboard, and for SampConnect while the member is in there.
// This site's own server says which kind, how many and since when (GET /api/v1/me/connect/panel), never a name or a topic. MADP
// switches it on. The numbers go to the SampConnect frame in this browser only (PanelToFrame in Connect.jsx); no server of
// SampConnect gets them. The same file is used by the T2O, MFR and MHO sites; each passes `site.panel()` and `site.goPanel(kind)`.
import React from "react";

const EVERY = 60_000, REST = 20_000, OFF_REST = 10 * 60_000; // while it is switched off, asking now and then is enough
const KINDS = {
  survey: { title: (n) => (n === 1 ? "New survey available" : `${n > 99 ? "99+" : n} new surveys available`), body: "Open Surveys to take part.", icon: "M9 3h6v3H9zM15 4.5h3V21H6V4.5h3M9 11h6M9 15h4" },
  profile: { title: (n) => (n === 1 ? "New profile to complete" : `${n > 99 ? "99+" : n} new profiles to complete`), body: "Open Profiles to fill it in.", icon: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8M4 21a8 8 0 0 1 16 0" },
};
/** The sign beside the entry in the bell. */
export const PanelNewsIcon = ({ kind, size = 34 }) => (
  <span className="cnx-panel-sign" data-kind={kind} style={{ width: size, height: size }} aria-hidden="true">
    <svg viewBox="0 0 24 24" width={size * 0.56} height={size * 0.56} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" focusable="false"><path d={KINDS[kind]?.icon} /></svg>
  </span>
);

let known = { member: null, on: false, panel: null, items: [] };
let askedAt = 0, users = 0, timer = null;
const listeners = new Set();
const tellAll = () => listeners.forEach((f) => f({}));
const seenKey = (member) => `panelnews.seen.${member}`;
const seenBy = (member) => { try { return JSON.parse(window.localStorage.getItem(seenKey(member))) || {}; } catch { return {}; } };

function ask(site, member) {
  if (known.member !== member) { known = { member, on: false, panel: null, items: [] }; askedAt = 0; }
  const rest = askedAt && !known.on ? OFF_REST : REST;
  if (document.hidden || Date.now() - askedAt < rest) return;
  askedAt = Date.now();
  const mine = known;
  site.panel()
    .then((r) => {
      if (known !== mine) return; // somebody else has signed in
      mine.on = Boolean(r?.on);
      mine.panel = typeof r?.panel === "string" ? r.panel : null;
      mine.items = mine.on && Array.isArray(r.items) ? r.items.filter((i) => KINDS[i?.kind] && i.count > 0 && typeof i.at === "string") : [];
      tellAll();
    })
    .catch(() => {}); // the next look will tell
}

/** { on, panel, items, unread, open(item), read(ids?) }. An item: { id, kind, count, at, isNew, title, body, text }, newest first. */
export function usePanelNews(site, member) {
  const [, redraw] = React.useState({});
  const now = React.useRef(site);
  now.current = site;
  React.useEffect(() => {
    if (!member) return undefined;
    const look = () => ask(now.current, member);
    const other = (e) => { if (e.key === seenKey(member)) tellAll(); }; // read in another tab
    listeners.add(redraw);
    look();
    redraw({});
    if (users++ === 0) timer = setInterval(look, EVERY);
    document.addEventListener("visibilitychange", look);
    window.addEventListener("focus", look);
    window.addEventListener("storage", other);
    return () => {
      listeners.delete(redraw);
      if (--users === 0) clearInterval(timer);
      document.removeEventListener("visibilitychange", look);
      window.removeEventListener("focus", look);
      window.removeEventListener("storage", other);
    };
  }, [member]);

  const mine = member && known.member === member ? known : { on: false, panel: null, items: [] };
  const seen = mine.items.length ? seenBy(member) : {};
  const items = mine.items
    .map((i) => { const k = KINDS[i.kind], title = k.title(i.count); return { id: `panel-${i.kind}`, kind: i.kind, count: i.count, at: i.at, isNew: !(seen[i.kind] >= i.at), title, body: k.body, text: title }; })
    .sort((a, b) => b.at.localeCompare(a.at));
  const read = (ids) => {
    const all = seenBy(member);
    items.filter((i) => !ids || ids.includes(i.id)).forEach((i) => { all[i.kind] = i.at; });
    try { window.localStorage.setItem(seenKey(member), JSON.stringify(all)); } catch { /* a private window forgets it */ }
    tellAll();
  };
  const open = (item) => { read([item.id]); now.current.goPanel(item.kind); };
  return { on: mine.on, panel: mine.panel, items, unread: items.filter((i) => i.isNew).length, open, read };
}
