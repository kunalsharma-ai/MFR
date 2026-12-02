"use client";
// Member-area ad space. Renders nothing unless the build has NEXT_PUBLIC_ADS=demo|live (see ./slots.js).
// Same two looks as the website: paid ads are plain cards labelled "Sponsored" (+ DEMO), Frequent Research products
// carry the "FR" mark and a warm tint. Colours, fonts and radii come from the member hub's own skin variables, so
// the ads follow the Consumer / Professional / Teen look and the dark and night themes.
import { useEffect, useRef, useState } from "react";
import { api } from "@/util";
import Icon from "@/app/(memberpages)/member/hub/icons.jsx";
import { ADS_MODE, DEMO, MEMBER_SLOTS } from "./slots";
import "./member-ads.css";

let feed = null; // one request per page load for the live mode
function useFeed() {
  const [data, setData] = useState(feed && feed.value);
  useEffect(() => {
    if (ADS_MODE !== "live") return undefined;
    let alive = true;
    if (!feed) feed = { p: api.get("/api/v1/ads/serve?area=member").then((r) => (feed.value = r?.data || r || null)).catch(() => null) };
    feed.p.then((v) => alive && setData(v));
    return () => { alive = false; };
  }, []);
  return data;
}

const device = () => (typeof window === "undefined" ? "desktop" : window.innerWidth < 720 ? "mobile" : window.innerWidth < 1100 ? "tablet" : "desktop");
function send(events) {
  if (ADS_MODE !== "live") return; // demo ads are never counted
  try { api.post("/api/v1/ads/event", { area: "member", events }).catch(() => {}); } catch { /* never break the page */ }
}
function safe(u, slot) {
  try {
    const url = new URL(u);
    if (url.protocol !== "https:") return null;
    if (!url.searchParams.has("utm_source")) { url.searchParams.set("utm_source", "myfrequentrewards"); url.searchParams.set("utm_medium", "member"); url.searchParams.set("utm_campaign", slot); }
    return url.toString();
  } catch { return null; }
}

function useSeen(slot, items) {
  const ref = useRef(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || !items?.length || typeof IntersectionObserver === "undefined") return undefined;
    let t = 0;
    const io = new IntersectionObserver(([e]) => {
      if (e.isIntersecting) t = setTimeout(() => { send(items.map((it) => ({ type: "impression", slot, page: location.pathname, device: device(), campaign: it.campaignId, creative: it.key }))); io.disconnect(); }, 1000);
      else clearTimeout(t);
    }, { threshold: 0.5 });
    io.observe(el);
    return () => { clearTimeout(t); io.disconnect(); };
  }, [slot, items]);
  return ref;
}

function Label({ it }) {
  const house = it.kind === "house";
  return (
    <span className="ma-label">
      {house ? <i className="ma-fr" aria-hidden="true">FR</i> : null}
      {house ? "From the Frequent Research family" : "Sponsored"}
      {it.demo ? <b className="ma-demo">DEMO</b> : null}
    </span>
  );
}
const Mark = ({ it, size = 36 }) => <span className="ma-mark" style={{ "--c1": it.c1, "--c2": it.c2, "--s": `${size}px` }} aria-hidden="true">{it.mark || it.brand?.[0]}</span>;
const Art = ({ it, sq }) => (
  <span className={`ma-art ${sq ? "sq" : ""}`} style={{ "--c1": it.c1, "--c2": it.c2 }} aria-hidden="true">
    {it.image ? <img src={it.image} alt="" loading="lazy" /> : <span className="ma-art-ico"><Icon name={it.icon || "sparkles"} size={sq ? 22 : 28} /></span>}
  </span>
);
function Cta({ it, slot, className = "ma-cta" }) {
  const href = safe(it.url, slot);
  if (!href) return null;
  return <a className={className} href={href} target="_blank" rel="sponsored noopener noreferrer" onClick={() => send([{ type: "click", slot, page: location.pathname, device: device(), campaign: it.campaignId, creative: it.key }])}>{it.cta || "Learn more"} <Icon name="arrow" size={14} /></a>;
}
const aria = (it) => `${it.kind === "house" ? "Promotion" : "Advertisement"}: ${it.brand}`;
const cls = (it, x) => `ma ${it.kind === "house" ? "ma-house" : "ma-sponsor"} ${x}`;

/**
 * <MemberAd slot="member.dashboard" teen={hub.type === 'teen'} />
 * `as="li"` renders the in-list card as a list item (surveys grid).
 */
export default function MemberAd({ slot, teen = false, as }) {
  const live = useFeed();
  const def = MEMBER_SLOTS[slot];
  let items = null;
  if (ADS_MODE === "demo" && def) items = (teen ? def.teen : def.demo).map((k) => ({ key: k, ...DEMO[k] }));
  if (ADS_MODE === "live" && live && live.placements && live.placements[slot]) items = live.placements[slot].creatives;
  if (items && teen) items = items.filter((it) => it.kind === "house" && it.teenSafe !== false);
  const ref = useSeen(slot, items);
  if (ADS_MODE === "off" || !def || !items || !items.length) return null;
  const it = items[0];
  const format = def.format;
  if (format === "note" || (teen && format !== "family" && format !== "infeed")) {
    return (
      <aside ref={ref} className={cls(it, "ma-note")} aria-label={aria(it)} style={{ "--c1": it.c1, "--c2": it.c2 }}>
        <Mark it={it} />
        <div className="ma-copy"><Label it={it} /><p><strong>{it.title}</strong> <span>{it.body}</span></p></div>
        <Cta it={it} slot={slot} />
      </aside>
    );
  }
  if (format === "infeed") {
    const Tag = as || "div";
    return (
      <Tag ref={ref} className={cls(it, "ma-infeed")} aria-label={aria(it)} style={{ "--c1": it.c1, "--c2": it.c2 }}>
        <Art it={it} />
        <div className="ma-copy"><Label it={it} /><b className="ma-title">{it.title}</b><span className="ma-body">{it.body}</span><span className="ma-brand"><Mark it={it} size={20} /> {it.brand}</span></div>
        <Cta it={it} slot={slot} />
      </Tag>
    );
  }
  if (format === "pair") {
    return (
      <div ref={ref} className="ma-pair">
        {items.slice(0, 2).map((x) => (
          <aside key={x.key || x.campaignId} className={cls(x, "ma-pair-card")} aria-label={aria(x)} style={{ "--c1": x.c1, "--c2": x.c2 }}>
            <Art it={x} sq />
            <div className="ma-copy"><Label it={x} /><b className="ma-title">{x.title}</b><Cta it={x} slot={slot} /></div>
          </aside>
        ))}
      </div>
    );
  }
  if (format === "family") {
    return (
      <aside ref={ref} className="ma ma-house ma-family" aria-label="Promotion: the Frequent Research family">
        <p className="ma-family-head"><Label it={{ kind: "house" }} /></p>
        <ul>
          {items.slice(0, 4).map((x) => (
            <li key={x.key || x.campaignId} style={{ "--c1": x.c1, "--c2": x.c2 }}>
              <Mark it={x} size={34} />
              <span><b>{x.brand}</b><small>{x.title}</small></span>
              <Cta it={x} slot={slot} className="ma-cta sm" />
            </li>
          ))}
        </ul>
      </aside>
    );
  }
  return (
    <aside ref={ref} className={cls(it, "ma-feature")} aria-label={aria(it)} style={{ "--c1": it.c1, "--c2": it.c2 }}>
      <Art it={it} />
      <div className="ma-copy"><Label it={it} /><span className="ma-brand"><Mark it={it} size={22} /> {it.brand}</span><b className="ma-title">{it.title}</b><span className="ma-body">{it.body}</span><Cta it={it} slot={slot} /></div>
    </aside>
  );
}
