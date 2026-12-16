// Page videos managed from MADP (Kunal, 16 Dec 2026).
//
// MADP's "Site videos" screen publishes one console page with the key `site-videos`, which this site reads from
// GET /api/v1/content/site-videos. Its body is one table with two columns, Page | YouTube link:
//   - Page is a page path from this site's own video list (for example "/" or "/how-it-works"),
//     or the word "channel" for the YouTube channel link (the Subscribe and "Watch on YouTube" buttons).
//   - YouTube link is a youtu.be / youtube.com link (watch, shorts, embed or live) or a bare 11-character video ID.
//
// Safe by default: an empty, missing or non-YouTube link keeps the video built into this site for that page, and so
// does anything going wrong while reading the list (nothing published yet = 404, offline, slow, bad JSON). The list is
// read once per page load, only in the browser and only after the page has rendered, so the prerendered HTML, SEO
// and first paint are exactly what they were without it.
import { useEffect, useState } from 'react';

const TIMEOUT_MS = 6000;

/** "https://youtu.be/ID?t=30" → { id, start } (null if it is not a YouTube link). */
export function parseYouTubeLink(url) {
  const s = String(url || '').trim();
  if (/^[\w-]{11}$/.test(s)) return { id: s, start: 0 };
  try {
    const u = new URL(s);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
    const host = u.hostname.toLowerCase().replace(/^(www|m)\./, '');
    const id = host === 'youtu.be'
      ? u.pathname.slice(1).split('/')[0]
      : /^youtube(-nocookie)?\.com$/.test(host) && (u.searchParams.get('v') || (u.pathname.match(/\/(embed|shorts|live)\/([\w-]{11})/) || [])[2]);
    if (!/^[\w-]{11}$/.test(id || '')) return null;
    const t = String(u.searchParams.get('t') || u.searchParams.get('start') || '').match(/^(?:(\d+)m)?(?:(\d+)s?)?$/);
    return { id, start: t ? (+t[1] || 0) * 60 + (+t[2] || 0) : 0 };
  } catch {
    return null;
  }
}

/** A YouTube channel link (https://www.youtube.com/@Name, /channel/…, /c/…, /user/…), cleaned; '' otherwise. */
export function parseChannelLink(url) {
  try {
    const u = new URL(String(url || '').trim());
    const host = u.hostname.toLowerCase().replace(/^(www|m)\./, '');
    if (u.protocol !== 'https:' || host !== 'youtube.com') return '';
    const p = u.pathname.replace(/\/+$/, '');
    if (!/^\/(@[\w.-]{1,100}|channel\/[\w-]{1,100}|c\/[\w.-]{1,100}|user\/[\w.-]{1,100})$/.test(p)) return '';
    return `https://www.youtube.com${p}`;
  } catch {
    return '';
  }
}

/** "/How-It-Works/?x=1" → "/how-it-works": the form both the list and the site's paths are compared in. */
export const pagePath = (p) => (String(p || '/').trim().split(/[?#]/)[0].replace(/\/+$/, '') || '/').toLowerCase();

/** The published console page → { pages: Map(path → { id, start }), channel }. Bad rows are skipped. */
export function readSiteVideos(page) {
  const out = { pages: new Map(), channel: '' };
  const body = page && Array.isArray(page.body) ? page.body : [];
  for (const block of body) {
    const rows = block && block.table && Array.isArray(block.table.rows) ? block.table.rows : [];
    for (const row of rows) {
      if (!Array.isArray(row) || row.length < 2) continue;
      const key = String(row[0] ?? '').trim();
      const link = String(row[1] ?? '').trim();
      if (!key || !link) continue;
      if (key.toLowerCase() === 'channel') {
        const c = parseChannelLink(link);
        if (c) out.channel = c;
        continue;
      }
      const yt = parseYouTubeLink(link);
      if (yt) out.pages.set(pagePath(key), yt);
    }
  }
  return out;
}

let current = { pages: new Map(), channel: '' };
let started = false;
const listeners = new Set();

/** Applies a list read from MADP (also used by tests). */
export function setSiteVideos(next) {
  current = next && next.pages instanceof Map ? next : { pages: new Map(), channel: '' };
  listeners.forEach((fn) => fn());
}

/** Reads the list once per page load. Never throws; on any problem the built-in videos stay. */
export function loadSiteVideos(url) {
  if (started || !url || typeof window === 'undefined' || typeof fetch !== 'function') return;
  started = true;
  const ctl = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = setTimeout(() => ctl && ctl.abort(), TIMEOUT_MS);
  fetch(url, { headers: { Accept: 'application/json' }, signal: ctl ? ctl.signal : undefined })
    .then((r) => (r.ok ? r.json() : null))
    .then((j) => {
      const next = readSiteVideos(j && j.data);
      if (next.pages.size || next.channel) setSiteVideos(next);
    })
    .catch(() => {})
    .finally(() => clearTimeout(timer));
}

/** The MADP video for a page path, or null to keep the built-in one. */
export const siteVideo = (path) => current.pages.get(pagePath(path)) || null;
/** The MADP channel link, or the built-in one. */
export const siteChannel = (fallback) => current.channel || fallback;

// The merged entry is cached per built-in entry, so a component gets the same object on every render until the list
// actually changes (effects that depend on the entry don't restart on each render).
const merged = new WeakMap();
/** entry with MADP's video for `path` applied by `apply(entry, { id, start })`; the entry itself when there is none. */
export function withSiteVideo(entry, path, apply) {
  if (!entry || typeof entry !== 'object') return entry;
  const o = siteVideo(path);
  if (!o) return entry;
  const hit = merged.get(entry);
  if (hit && hit.o === o) return hit.v;
  const v = apply(entry, o);
  merged.set(entry, { o, v });
  return v;
}

/** Re-renders the calling component once MADP's list has arrived (and starts reading it). */
export function useSiteVideos(url) {
  const [, setTick] = useState(0);
  useEffect(() => {
    const fn = () => setTick((n) => n + 1);
    listeners.add(fn);
    loadSiteVideos(url);
    return () => {
      listeners.delete(fn);
    };
  }, [url]);
}
