// Ad spaces (on build). Imported through the `mfr-ads` alias only when the site is built with VITE_ADS=on; otherwise
// src/ads/off.jsx is used and nothing here (code or CSS) ships. Every ad and every place is set in src/ads/config.js,
// and, once the ad manager is in use, by the live feed GET /api/v1/ads/serve (managed in the admin "Ads" page).
//
// Rules this file keeps (see docs/ad-spaces.md):
//  • every ad says what it is (Sponsored / From the Frequent Research family, and DEMO for demo ads)
//  • no layout shift: slots are server-rendered with their final size; the live feed only swaps text inside them
//  • no third-party scripts, no autoplay, no sound; the only motion is a slow drift in the art, paused off-screen
//  • links open in a new tab with rel="sponsored noopener noreferrer" and UTM tags; only https links are used
//  • impressions (half the ad on screen for 1 s) and clicks are counted without personal data
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useLocation } from 'react-router-dom';
import Icon from '../components/Icon.jsx';
import { AD_SETTINGS, CREATIVES, PLACEMENTS } from './config.js';
import { dismiss, isDismissed } from '../utils/dismiss.js';
import { store } from '../utils/storage.js';
import './ads.css';

// ── live feed (admin-managed campaigns) ──────────────────────────────────────────────────────────────────────────
// One request per visit, after the page has loaded and gone idle. Until it answers (or if it fails), the
// config's own ads are shown, so the page never waits for it.
let live = null;
let started = false;
const subs = new Set();
const emit = () => subs.forEach((f) => f());
function startLive() {
  if (started || typeof window === 'undefined' || !AD_SETTINGS.live?.url) return;
  started = true;
  const go = () => {
    fetch(`${AD_SETTINGS.live.url}?site=${encodeURIComponent(AD_SETTINGS.live.site || 'mfr')}`, { credentials: 'omit' })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => { if (j && j.data && j.data.placements) { live = j.data; emit(); } })
      .catch(() => {});
  };
  const idle = window.requestIdleCallback || ((fn) => setTimeout(fn, 1800));
  if (document.readyState === 'complete') idle(go, { timeout: 4000 });
  else window.addEventListener('load', () => idle(go, { timeout: 4000 }), { once: true });
}
const subscribe = (f) => { subs.add(f); startLive(); return () => subs.delete(f); };
const getLive = () => live;
const getLiveServer = () => null;

const safeUrl = (u) => {
  try {
    const url = new URL(u);
    return url.protocol === 'https:' ? url : null;
  } catch { return null; }
};
function withUtm(u, slot, format) {
  const url = safeUrl(u);
  if (!url) return null;
  if (!url.searchParams.has('utm_source')) {
    url.searchParams.set('utm_source', AD_SETTINGS.utm.source);
    url.searchParams.set('utm_medium', format || AD_SETTINGS.utm.medium);
    url.searchParams.set('utm_campaign', slot);
  }
  return url.toString();
}

// Made-up DEMO advertisers only in a VITE_ADS=demo build (see config.js).
const DEMO_OK = import.meta.env.VITE_ADS === 'demo';
const usable = (c) => c && (DEMO_OK || !c.demo);

// Resolves a placement to its creatives: live campaign first (when the ad manager serves one), else config.
function useAd(id) {
  const feed = useSyncExternalStore(subscribe, getLive, getLiveServer);
  const base = PLACEMENTS[id];
  const fromFeed = feed && feed.placements ? feed.placements[id] : undefined;
  if (fromFeed === null) return null; // switched off in the ad manager
  if (fromFeed && fromFeed.creatives && fromFeed.creatives.length) {
    return { ...base, ...fromFeed, id, items: fromFeed.creatives };
  }
  if (!base || base.on === false) return null;
  const ids = base.creatives || [base.creative];
  const items = ids.map((k) => (usable(CREATIVES[k]) ? { key: k, ...CREATIVES[k] } : null)).filter(Boolean);
  if (base.teen) for (let i = items.length - 1; i >= 0; i -= 1) if (!items[i].teenSafe) items.splice(i, 1);
  return items.length ? { ...base, id, items } : null;
}

// ── measurement ──────────────────────────────────────────────────────────────────────────────────────────────────
// Counted on the server per day, campaign, page and device. A random visitor id (no name, e-mail or IP) is added
// only when the visitor accepted analytics cookies, for the "unique views" figure; otherwise it is left out.
const queue = [];
let flushT = 0;
const device = () => (typeof window === 'undefined' ? 'desktop' : window.innerWidth < 720 ? 'mobile' : window.innerWidth < 1100 ? 'tablet' : 'desktop');
function visitorId() {
  const choice = store.get('mfr_cookie_choice');
  if (!choice || !choice.analytics) return undefined;
  let v = store.get('mfr_ad_vid');
  if (!v) { v = Math.random().toString(36).slice(2) + Date.now().toString(36); store.set('mfr_ad_vid', v); }
  return v;
}
function flush() {
  flushT = 0;
  if (!queue.length) return;
  const body = JSON.stringify({ site: AD_SETTINGS.live?.site || 'mfr', vid: visitorId(), events: queue.splice(0, 50) });
  try {
    if (AD_SETTINGS.live?.events) {
      const ok = navigator.sendBeacon && navigator.sendBeacon(AD_SETTINGS.live.events, new Blob([body], { type: 'application/json' }));
      if (!ok) fetch(AD_SETTINGS.live.events, { method: 'POST', body, headers: { 'Content-Type': 'application/json' }, keepalive: true, credentials: 'omit' }).catch(() => {});
    }
  } catch { /* never let measurement break the page */ }
}
function track(type, slot, item) {
  if (!AD_SETTINGS.track || typeof window === 'undefined') return;
  const ev = { type, slot, page: window.location.pathname, device: device(), campaign: item.campaignId || undefined, creative: item.key || undefined };
  (window.dataLayer = window.dataLayer || []).push({ event: `mfr_ad_${type}`, ad_slot: slot, ad_brand: item.brand, ad_kind: item.kind });
  queue.push(ev);
  if (type === 'click') flush();
  else if (!flushT) flushT = setTimeout(flush, 4000);
}
if (typeof window !== 'undefined') window.addEventListener('pagehide', flush);

function useImpression(slot, items) {
  const ref = useRef(null);
  const key = items.map((i) => i.campaignId || i.key).join('|');
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined') return undefined;
    let t = 0;
    const io = new IntersectionObserver(([e]) => {
      if (e.isIntersecting) t = setTimeout(() => { items.forEach((it) => track('impression', slot, it)); io.disconnect(); }, 1000);
      else clearTimeout(t);
    }, { threshold: 0.5 });
    io.observe(el);
    return () => { clearTimeout(t); io.disconnect(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slot, key]);
  return ref;
}

// ── shared pieces ────────────────────────────────────────────────────────────────────────────────────────────────
function Label({ item, compact, plain }) {
  const [open, setOpen] = useState(false);
  const house = item.kind === 'house';
  return (
    <span className="ad-label">
      {house ? <i className="ad-fr" aria-hidden="true">FR</i> : null}
      <span>{house ? (compact ? 'Our family' : AD_SETTINGS.labels.house) : AD_SETTINGS.labels.sponsor}</span>
      {item.demo && AD_SETTINGS.showDemoTag ? <b className="ad-demo">DEMO</b> : null}
      {plain ? null : <button type="button" className="ad-why" aria-expanded={open} aria-label="Why am I seeing this?" onClick={(e) => { e.preventDefault(); e.stopPropagation(); setOpen((v) => !v); }}>i</button>}
      {open ? (
        <span className="ad-why-pop" role="note">
          {house
            ? 'A product from Frequent Research, the company behind MyFrequentRewards.'
            : 'A paid ad chosen for this page’s topic. It is not a MyFrequentRewards reward and the advertiser never sees your details.'}
        </span>
      ) : null}
    </span>
  );
}

function Mark({ item, size = 40 }) {
  return (
    <span className="ad-mark" style={{ '--c1': item.c1, '--c2': item.c2, '--s': `${size}px` }} aria-hidden="true">
      {item.logo ? <img src={item.logo} alt="" width={size} height={size} loading="lazy" decoding="async" /> : (item.mark || item.brand?.[0])}
    </span>
  );
}

// Demo art: drawn in CSS (no image requests). A real campaign uses its uploaded image instead.
function Art({ item, className = '' }) {
  if (item.image) {
    return <span className={`ad-art has-img ${className}`}><img src={item.image} alt="" loading="lazy" decoding="async" width="640" height="360" /></span>;
  }
  return (
    <span className={`ad-art a-${item.art || 'orbit'} ${className}`} style={{ '--c1': item.c1, '--c2': item.c2 }} aria-hidden="true">
      <i className="ad-a1" /><i className="ad-a2" /><i className="ad-a3" />
      <span className="ad-art-ico"><Icon name={item.icon || 'sparkle'} size={30} /></span>
    </span>
  );
}

function Cta({ item, slot, format, className = 'ad-cta' }) {
  const href = withUtm(item.url, slot, format);
  if (!href) return null;
  return (
    <a className={className} href={href} target="_blank" rel="sponsored noopener noreferrer" onClick={() => track('click', slot, item)}>
      {item.cta || 'Learn more'} <Icon name="arrow" size={15} />
    </a>
  );
}

const cls = (item, extra) => `ad ${item.kind === 'house' ? 'ad-house' : 'ad-sponsor'} ${extra}`;

// ── formats ─────────────────────────────────────────────────────────────────────────────────────────────────────
function Note({ ad }) {
  const it = ad.items[0];
  const ref = useImpression(ad.id, [it]);
  return (
    <div className="container ad-wrap ad-wrap-note">
      <aside ref={ref} className={cls(it, 'ad-note')} aria-label={`${it.kind === 'house' ? 'Promotion' : 'Advertisement'}: ${it.brand}`} style={{ '--c1': it.c1, '--c2': it.c2 }}>
        <Mark item={it} size={36} />
        <div className="ad-note-copy">
          <Label item={it} compact />
          <p><strong>{it.title}</strong> <span>{it.body}</span></p>
        </div>
        <Cta item={it} slot={ad.id} format="note" />
      </aside>
    </div>
  );
}

function Feature({ ad }) {
  const it = ad.items[0];
  const ref = useImpression(ad.id, [it]);
  const [more, setMore] = useState(false);
  return (
    <div className="container ad-wrap">
      <aside ref={ref} className={cls(it, 'ad-feature')} aria-label={`${it.kind === 'house' ? 'Promotion' : 'Advertisement'}: ${it.brand}`} style={{ '--c1': it.c1, '--c2': it.c2 }}>
        {it.video ? <VideoArt item={it} slot={ad.id} /> : <Art item={it} />}
        <div className="ad-feature-copy">
          <Label item={it} />
          <p className="ad-brand"><Mark item={it} size={28} /> {it.brand}</p>
          <h3 className="ad-title">{it.title}</h3>
          <p className="ad-body">{it.body}</p>
          {it.points && it.points.length ? (
            <>
              <button type="button" className="ad-more" aria-expanded={more} onClick={() => { setMore((v) => !v); if (!more) track('expand', ad.id, it); }}>
                {more ? 'Show less' : 'What you get'} <Icon name="chevron" size={14} />
              </button>
              <ul className={`ad-points ${more ? 'open' : ''}`} hidden={!more}>
                {it.points.map((p) => <li key={p}><Icon name="check" size={14} stroke={2.6} /> {p}</li>)}
              </ul>
            </>
          ) : null}
          <Cta item={it} slot={ad.id} format="feature" />
        </div>
      </aside>
    </div>
  );
}

// Short promo video: never autoplays, never has sound on by default, loads nothing until played.
function VideoArt({ item, slot }) {
  const [play, setPlay] = useState(false);
  const v = useRef(null);
  useEffect(() => { if (play && v.current) v.current.play().catch(() => {}); }, [play]);
  return (
    <span className={`ad-art ad-video a-${item.art || 'wave'} ${play ? 'is-playing' : ''}`} style={{ '--c1': item.c1, '--c2': item.c2 }}>
      {play ? (
        <video ref={v} src={item.video} muted playsInline controls preload="none" width="640" height="360" onEnded={() => track('video_end', slot, item)} />
      ) : (
        <>
          <i className="ad-a1" aria-hidden="true" /><i className="ad-a2" aria-hidden="true" /><i className="ad-a3" aria-hidden="true" />
          <button type="button" className="ad-play" onClick={() => { setPlay(true); track('video_play', slot, item); }} aria-label={`Play ${item.brand} video (${item.videoSecs || 15} seconds, muted)`}>
            <span><Icon name="arrow" size={22} /></span>
          </button>
          <small className="ad-dur">{item.videoSecs || 15}s · muted</small>
        </>
      )}
    </span>
  );
}

function Family({ ad }) {
  const ref = useImpression(ad.id, ad.items);
  return (
    <div className="container ad-wrap">
      <aside ref={ref} className="ad ad-house ad-family" aria-label="Promotion: the Frequent Research family">
        <div className="ad-family-head">
          <Label item={{ kind: 'house' }} />
          <p className="ad-family-title">More ways to share your views, from the people behind MyFrequentRewards</p>
        </div>
        <ul className="ad-family-row">
          {ad.items.map((it) => (
            <li key={it.key || it.campaignId} style={{ '--c1': it.c1, '--c2': it.c2 }}>
              <Mark item={it} size={38} />
              <b>{it.brand}</b>
              <span>{it.title}</span>
              <Cta item={it} slot={ad.id} format="family" className="ad-cta ad-cta-sm" />
            </li>
          ))}
        </ul>
      </aside>
    </div>
  );
}

function Pair({ ad }) {
  const ref = useImpression(ad.id, ad.items);
  return (
    <div className="container ad-wrap">
      <div ref={ref} className="ad-pair">
        {ad.items.slice(0, 2).map((it) => (
          <aside key={it.key || it.campaignId} className={cls(it, 'ad-pair-card')} aria-label={`${it.kind === 'house' ? 'Promotion' : 'Advertisement'}: ${it.brand}`} style={{ '--c1': it.c1, '--c2': it.c2 }}>
            <Art item={it} className="ad-art-sq" />
            <div>
              <Label item={it} compact />
              <p className="ad-brand">{it.brand}</p>
              <h3 className="ad-title">{it.title}</h3>
              <Cta item={it} slot={ad.id} format="pair" />
            </div>
          </aside>
        ))}
      </div>
    </div>
  );
}

// A card in the blog grid. Same frame as the blog cards around it; the art and the label make it an ad.
export function AdInfeedCard({ id, n }) {
  const ad = useAd(id);
  const it = ad ? ad.items[n % ad.items.length] : null;
  const ref = useRef(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || !it || typeof IntersectionObserver === 'undefined') return undefined;
    let t = 0;
    const io = new IntersectionObserver(([e]) => {
      if (e.isIntersecting) t = setTimeout(() => { track('impression', id, it); io.disconnect(); }, 1000);
      else clearTimeout(t);
    }, { threshold: 0.5 });
    io.observe(el);
    return () => { clearTimeout(t); io.disconnect(); };
  }, [id, it]);
  if (!it) return null;
  const href = withUtm(it.url, id, 'infeed');
  return (
    <li ref={ref} className={`bx-card ad-infeed ${it.kind === 'house' ? 'ad-house' : 'ad-sponsor'}`} style={{ '--i': 3, '--cc': it.c1, '--c1': it.c1, '--c2': it.c2 }}>
      <a href={href || undefined} target="_blank" rel="sponsored noopener noreferrer" onClick={() => track('click', id, it)}>
        <div className="bx-card-img"><Art item={it} /></div>
        <div className="bx-card-body">
          <Label item={it} compact plain />
          <h3>{it.title}</h3>
          <p>{it.body}</p>
          <span className="bx-foot">
            <span className="bx-date"><Mark item={it} size={20} /> {it.brand}</span>
            <span className="bx-go">{it.cta || 'Learn more'} <Icon name="arrow" size={14} /></span>
          </span>
        </div>
      </a>
    </li>
  );
}
export const adInfeedPositions = (id) => (PLACEMENTS[id] && PLACEMENTS[id].on !== false ? PLACEMENTS[id].every || [] : []);

function InArticle({ ad }) {
  const it = ad.items[0];
  const ref = useImpression(ad.id, [it]);
  return (
    <aside ref={ref} className={cls(it, 'ad-inarticle')} aria-label={`${it.kind === 'house' ? 'Promotion' : 'Advertisement'}: ${it.brand}`} style={{ '--c1': it.c1, '--c2': it.c2 }}>
      <Art item={it} className="ad-art-sq" />
      <div>
        <Label item={it} compact />
        <p className="ad-title">{it.title}</p>
        <p className="ad-body">{it.body}</p>
        <Cta item={it} slot={ad.id} format="inarticle" />
      </div>
    </aside>
  );
}

function Rail({ ad }) {
  const it = ad.items[0];
  const ref = useImpression(ad.id, [it]);
  return (
    <aside ref={ref} className={cls(it, 'ad-rail')} aria-label={`${it.kind === 'house' ? 'Promotion' : 'Advertisement'}: ${it.brand}`} style={{ '--c1': it.c1, '--c2': it.c2 }}>
      <Label item={it} compact />
      <Art item={it} />
      <p className="ad-brand"><Mark item={it} size={22} /> {it.brand}</p>
      <p className="ad-title">{it.title}</p>
      <Cta item={it} slot={ad.id} format="rail" />
    </aside>
  );
}

function Reads({ ad }) {
  const ref = useImpression(ad.id, ad.items);
  return (
    <aside ref={ref} className="ad ad-sponsor ad-reads" aria-label="From our partners">
      <p className="ad-reads-head">From our partners</p>
      <ul>
        {ad.items.slice(0, 3).map((it) => {
          const href = withUtm(it.url, ad.id, 'reads');
          return (
            <li key={it.key || it.campaignId} style={{ '--c1': it.c1, '--c2': it.c2 }}>
              <a href={href || undefined} target="_blank" rel="sponsored noopener noreferrer" onClick={() => track('click', ad.id, it)}>
                <Mark item={it} size={34} />
                <span><b>{it.title}</b><small>{it.brand} · <Label item={it} compact plain /></small></span>
              </a>
            </li>
          );
        })}
      </ul>
    </aside>
  );
}

function Presented({ ad }) {
  const it = ad.items[0];
  const ref = useImpression(ad.id, [it]);
  const href = withUtm(it.url, ad.id, 'presented');
  return (
    <p ref={ref} className={cls(it, 'ad-presented')} style={{ '--c1': it.c1, '--c2': it.c2 }}>
      <span className="ad-presented-by">Presented by</span>
      <a href={href || undefined} target="_blank" rel="sponsored noopener noreferrer" onClick={() => track('click', ad.id, it)}><Mark item={it} size={20} /> {it.brand}</a>
      <Label item={it} compact />
    </p>
  );
}

const FORMATS = { note: Note, feature: Feature, family: Family, pair: Pair, inarticle: InArticle, rail: Rail, reads: Reads, presented: Presented };

export function AdSlot({ id }) {
  const ad = useAd(id);
  if (!ad) return null;
  const F = FORMATS[ad.format];
  return F ? <F ad={ad} /> : null;
}

// ── anchor bar: once per visit, after the visitor has read part of the page; × hides it for the visit ────────────
export function AdAnchor() {
  const { pathname } = useLocation();
  const [show, setShow] = useState(false);
  const cfg = AD_SETTINGS.anchor;
  const feed = useSyncExternalStore(subscribe, getLive, getLiveServer);
  const fromFeed = feed ? feed.anchor : undefined; // null = switched off in the ad manager; undefined = use config
  const it = fromFeed === null ? null : fromFeed || (usable(CREATIVES[cfg.creative]) ? { key: cfg.creative, ...CREATIVES[cfg.creative] } : null);
  const blocked = !cfg.on || !it || cfg.exclude.some((p) => pathname === p || pathname.startsWith(`${p}/`));
  useEffect(() => {
    if (blocked || isDismissed('ad-anchor')) { setShow(false); return undefined; }
    let raf = 0;
    const check = () => {
      raf = 0;
      const max = document.documentElement.scrollHeight - window.innerHeight;
      const cookieOpen = !!document.querySelector('.cookie');
      if (max > 0 && window.scrollY / max >= cfg.afterScroll && !cookieOpen) {
        setShow(true);
        track('impression', 'anchor', it);
        window.removeEventListener('scroll', on);
      }
    };
    const on = () => { if (!raf) raf = requestAnimationFrame(check); };
    window.addEventListener('scroll', on, { passive: true });
    return () => { window.removeEventListener('scroll', on); if (raf) cancelAnimationFrame(raf); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [blocked, pathname]);
  // While the bar is up on phones, the floating video and help buttons move up by its height (ads.css).
  useEffect(() => {
    document.body.classList.toggle('ad-anchor-up', show);
    return () => document.body.classList.remove('ad-anchor-up');
  }, [show]);
  if (!show || blocked) return null;
  return (
    <aside className={cls(it, 'ad-anchor')} aria-label={`${it.kind === 'house' ? 'Promotion' : 'Advertisement'}: ${it.brand}`} style={{ '--c1': it.c1, '--c2': it.c2 }}>
      <Mark item={it} size={34} />
      <div className="ad-anchor-copy">
        <Label item={it} compact />
        <p>{it.title}</p>
      </div>
      <Cta item={it} slot="anchor" format="anchor" />
      <button type="button" className="ad-x" aria-label="Close this ad for this visit" onClick={() => { dismiss('ad-anchor'); setShow(false); track('close', 'anchor', it); }}>
        <Icon name="close" size={16} />
      </button>
    </aside>
  );
}

export const ADS_ON = true;
