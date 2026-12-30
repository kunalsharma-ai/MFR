"use client";
// What is new in SampConnect, as a card with a name, a photo and the member's own sound, on every page of the dashboard. Each
// thing is shown once. Whether it pops up, how long and how it sounds is the member's choice in SampConnect (Settings,
// Notifications). The same file is used by the T2O, MFR and MHO sites.
import React from "react";
import { ConnectLogo, connectIsOpen, lookNow, memory, openConnect, useConnectNews, useConnectState, wasSeenThere } from "./Connect.jsx";
import { pushListen, pushOn, pushState, pushTold } from "./push.js";

const SAYS = {
  messages: (n) => (n ? "sent you a message" : "You have a new message"),
  requests: (n) => (n ? "wants to connect with you" : "Somebody wants to connect with you"),
  connected: (n) => (n ? "accepted your request" : "Somebody accepted your request"),
  updates: (n) => (n ? "has an update for you" : "You have a new update"),
  support: () => "The support team has answered you",
};
// SampConnect says what happened; an older one leaves it to the words above.
const wordsOf = (kind, a) => a.text || SAYS[kind](a.name);
/** What is new of one kind, newest first. Three new posts say the same, so they are one card. */
const listOf = (i) => (i.alerts?.length ? i.alerts : [i.alert]).filter((a, n, all) => n === all.findIndex((b) => b.name === a.name && b.text === a.text));
const rangKey = (member) => `sampconnect.rang.${member}`;
const CHAT_REST = 60_000; // one chat rings once a minute
const poppedKey = (member) => `sampconnect.popped.${member}`;
const OFFER = "sampconnect.offer";

function ring(alert) {
  if (!alert.sound || !alert.volume) return;
  const audio = new Audio(alert.sound);
  audio.volume = alert.volume / 100;
  audio.play().catch(() => {}); // before the first click on a page the browser keeps it silent
}

/** One sound for everything that just came, and none for a chat that rang a moment ago. */
function ringFor(show, member) {
  const now = Date.now(), rang = Object.fromEntries(Object.entries(memory.get(rangKey(member))).filter(([, at]) => now - at < CHAT_REST));
  const loud = show.find((c) => c.kind !== "messages" || !(c.open in rang));
  show.forEach((c) => { if (c.kind === "messages" && !(c.open in rang)) rang[c.open] = now; });
  memory.set(rangKey(member), rang);
  if (loud) ring(loud);
}

function Card({ card, site, close, offer }) {
  const [held, setHeld] = React.useState(false);
  const [photo, setPhoto] = React.useState(Boolean(card.photo));
  React.useEffect(() => {
    if (held || card.seconds === null) return undefined;
    const timer = setTimeout(close, card.seconds * 1000);
    return () => clearTimeout(timer);
  }, [held]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <li className="cnx-toast" onPointerEnter={() => setHeld(true)} onPointerLeave={() => setHeld(false)} onFocus={() => setHeld(true)} onBlur={() => setHeld(false)}>
      <button type="button" className="cnx-toast-main" onClick={() => { close(); openConnect(site, card.section, card.open); }}>
        <span className="cnx-toast-face">
          {photo ? <img src={card.photo} alt="" referrerPolicy="no-referrer" onError={() => setPhoto(false)} /> : card.name ? <b aria-hidden="true">{card.name.slice(0, 1).toUpperCase()}</b> : <ConnectLogo size={44} />}
          {(photo || card.name) && <i><ConnectLogo size={20} /></i>}
        </span>
        <span className="cnx-toast-words"><b>{card.name || "SampConnect"}</b><span>{card.words}{card.more > 0 ? `, and ${card.more} more` : ""}</span></span>
      </button>
      <button type="button" className="cnx-toast-x" aria-label="Close" onClick={close}>×</button>
      {offer}
    </li>
  );
}

export function ConnectAlerts({ site, member }) {
  const s = useConnectState(site, member);
  const { items } = useConnectNews(site, member);
  const [cards, setCards] = React.useState([]);
  const [offer, setOffer] = React.useState(""); // "", ask, busy, on, no
  const live = s.show && s.state === "open";
  const now = React.useRef(site);
  now.current = site;

  React.useEffect(() => {
    if (!live) { setCards([]); return undefined; }
    const stop = pushListen({ push: (b) => now.current.push(b) }, { news: () => lookNow(now.current), open: (link) => openConnect(now.current, undefined, link) });
    if (!memory.get(OFFER).done) pushState().then((is) => setOffer((o) => o || (is === "off" ? "ask" : "")));
    return stop;
  }, [live, member]);

  const latest = items.filter((i) => i.alert).map((i) => `${i.kind}:${i.alert.at}`).join("|");
  React.useEffect(() => {
    if (!live || !latest || connectIsOpen()) return undefined;
    let gone = false;
    pushTold().then((told) => {
      if (gone) return;
      // read again just before: another tab may have shown it
      const popped = memory.get(poppedKey(member));
      const fresh = items.filter((i) => i.alert && !(popped[i.kind] >= i.alert.at));
      if (!fresh.length) return;
      memory.set(poppedKey(member), { ...popped, ...Object.fromEntries(fresh.map((i) => [i.kind, i.alert.at])) });
      const show = wasSeenThere() ? [] : fresh.filter((i) => i.isNew).flatMap((i) => {
        const list = listOf(i).filter((a) => !(popped[i.kind] >= a.at) && !(told >= a.at)).slice(0, 3);
        // people and chats are counted; of the rest each card says what it is
        const more = ["messages", "requests", "connected"].includes(i.kind) ? i.count - list.length : 0;
        return list.map((a, n) => ({ ...a, id: `${i.kind}:${a.at}:${a.open}`, kind: i.kind, section: i.section, words: wordsOf(i.kind, a), more: n === list.length - 1 ? more : 0 }));
      }).sort((a, b) => b.at.localeCompare(a.at)).slice(0, 3);
      if (!show.length) return;
      setCards((all) => [...show, ...all.filter((c) => !show.some((i) => i.kind === c.kind))].slice(0, 3));
      ringFor(show, member);
    });
    return () => { gone = true; };
  }, [latest, live, member]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!live || (!cards.length && offer !== "on")) return null;
  const done = (as) => { memory.set(OFFER, { done: true }); setOffer(as); if (as) setTimeout(() => setOffer(""), 5000); };
  const ask = offer === "ask" || offer === "busy" ? (
    <span className="cnx-toast-offer">
      <span>Get these also when the dashboard is closed? Your browser then shows this site’s address on them.</span>
      <button type="button" disabled={offer === "busy"} onClick={() => { setOffer("busy"); pushOn().then((is) => done(is === "on" ? "on" : "")); }}>{offer === "busy" ? "One moment…" : "Turn on"}</button>
      <button type="button" disabled={offer === "busy"} onClick={() => done("")}>No</button>
    </span>
  ) : null;
  return (
    <ul className="cnx cnx-toasts" role="status" aria-live="polite">
      {cards.map((c, n) => <Card key={c.id} card={c} site={site} close={() => setCards((all) => all.filter((x) => x.id !== c.id))} offer={n === 0 ? ask : null} />)}
      {offer === "on" && <li className="cnx-toast is-done">Notifications are on in this browser. You can change this in SampConnect under Settings.</li>}
    </ul>
  );
}
